import Constants from "expo-constants";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, type TextInputProps, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, T } from "@/components/ui";
import { cookieFrom, invitationFrom, serverFrom } from "@/core/address";
import { ConnectionTimeout, withDeadline } from "@/core/deadline";
import { saveSession, session } from "@/core/session";
import { color, font, PAD, RADIUS } from "@/theme";

function Field({ label, ...input }: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <T kind="small" tint={color.soft}>{label}</T>
      <TextInput
        {...input} accessibilityLabel={label} autoCapitalize="none" autoCorrect={false} placeholderTextColor={color.muted}
        style={styles.input}
      />
    </View>
  );
}

async function exchange(server: string, action: "login" | "accept", secret: string) {
  const { answer, body } = await withDeadline(async (signal) => {
    const answer = await fetch(`${server}/api/account/${action}`, {
      method: "POST", credentials: "omit", signal,
      headers: { "Content-Type": "application/json", Origin: server }, body: JSON.stringify({ secret }),
    });
    const body = (await answer.json().catch(() => null)) as { key?: string | null; error?: string } | null;
    return { answer, body };
  }).catch((error) => {
    if (error instanceof ConnectionTimeout) throw error;
    throw new Error("That address couldn’t be reached. Check it and your connection.");
  });
  if (!body) throw new Error("There’s no Streluxe at that address.");
  if (!answer.ok) throw new Error(body.error ?? "Signing in didn’t work.");
  const cookie = cookieFrom(answer.headers.get("set-cookie"));
  if (!cookie) throw new Error("The site didn’t open a session. Try again.");
  // An invitation works once, so its key has to be shown even if the phone won't store the session.
  await saveSession({ server, cookie }).catch(() => {});
  return body.key ?? null;
}

export function SignIn({ onDone }: { onDone: () => void }) {
  const { top, bottom, left, right } = useSafeAreaInsets();
  const [address, setAddress] = useState(session()?.server || (Constants.expoConfig?.extra?.server as string) || "");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [key, setKey] = useState("");
  const [copied, setCopied] = useState(false);
  // Either field takes a whole invitation link.
  const invitation = invitationFrom(secret) ?? invitationFrom(address);

  async function submit() {
    if (busy) return;
    setError("");
    const server = invitation?.server ?? serverFrom(address);
    if (!server) return setError("Enter the address of your Streluxe site.");
    if (!invitation && !secret.trim()) return setError("Enter your sign-in key.");
    setBusy(true);
    try {
      const created = await exchange(server, invitation ? "accept" : "login", invitation?.secret ?? secret.trim());
      if (created) setKey(created);
      else onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.page}>
      <ScrollView
        style={{ marginLeft: left, marginRight: right }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingTop: top + PAD, paddingBottom: bottom + PAD }]}
      >
        <T style={styles.brand}>STRELUXE</T>
        {key ? (
          <>
            <T kind="title">You’re in</T>
            <T>Save this key in a password manager. You’ll need it on other devices and after signing out. It’s shown only once.</T>
            <View style={styles.key}><T selectable tint={color.white}>{key}</T></View>
            <Button
              icon={copied ? "check" : undefined} label={copied ? "Copied" : "Copy key"}
              onPress={() => void Clipboard.setStringAsync(key).then(() => setCopied(true))}
            />
            <Button kind="primary" label="I saved my key" onPress={onDone} />
          </>
        ) : (
          <>
            <T kind="title">{invitation ? "You’re invited" : "Sign in"}</T>
            <T>
              {invitation ? "Accept this invitation to get your personal sign-in key."
                : "Streluxe is invite only. If you’re new here, paste the invitation link from the owner."}
            </T>
            <Field
              label="Site address" editable={!busy} value={address} onChangeText={setAddress} placeholder="streluxe.example" keyboardType="url"
              textContentType="URL" returnKeyType="next"
            />
            <Field
              label="Sign-in key or invitation link" editable={!busy} value={secret} onChangeText={setSecret} placeholder="Paste it here"
              secureTextEntry autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={submit}
            />
            {error !== "" && <T accessibilityRole="alert" tint="#ff8a8a">{error}</T>}
            <Button kind="primary" busy={busy} label={invitation ? "Accept invitation" : "Sign in"} onPress={submit} />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.black },
  content: { flexGrow: 1, justifyContent: "center", gap: 16, padding: PAD * 1.5, maxWidth: 480, width: "100%", alignSelf: "center" },
  brand: { color: color.red, fontFamily: font.narrow, fontSize: 30, lineHeight: 36, letterSpacing: 0.5 },
  field: { gap: 6 },
  input: {
    minHeight: 50, paddingHorizontal: 14, borderRadius: RADIUS, borderWidth: 1, borderColor: "rgba(255,255,255,0.3)",
    backgroundColor: color.surface, color: color.white, fontFamily: font.regular, fontSize: 16,
  },
  key: { padding: 14, borderRadius: RADIUS, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
});
