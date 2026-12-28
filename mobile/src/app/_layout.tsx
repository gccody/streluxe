import { Archivo_400Regular } from "@expo-google-fonts/archivo/400Regular";
import { Archivo_600SemiBold } from "@expo-google-fonts/archivo/600SemiBold";
import { Archivo_800ExtraBold } from "@expo-google-fonts/archivo/800ExtraBold";
import { ArchivoNarrow_700Bold } from "@expo-google-fonts/archivo-narrow/700Bold";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AccountError, accountRequest, connect, type Account } from "#web/core/account";
import { explain, fetchHome, RequestError } from "#web/core/api";
import { setHome } from "#web/core/catalog";
import { invalidateFields, needsProfileChoice } from "#web/core/store";
import { useStore } from "@/components/hooks";
import { Notice } from "@/components/notice";
import { Button, Empty } from "@/components/ui";
import { ConnectionTimeout, withDeadline } from "@/core/deadline";
import { leave } from "@/core/platform";
import { restoreSession, session } from "@/core/session";
import { ProfileGate } from "@/screens/ProfileGate";
import { SignIn } from "@/screens/SignIn";
import { color } from "@/theme";

void SplashScreen.preventAutoHideAsync();

type Stage = { name: "starting" } | { name: "signed-out" } | { name: "failed"; message: string } | { name: "in" };

export default function Root() {
  const [fonts] = useFonts({ Archivo_400Regular, Archivo_600SemiBold, Archivo_800ExtraBold, ArchivoNarrow_700Bold });
  const [stage, setStage] = useState<Stage>({ name: "starting" });
  const choosing = useStore(() => stage.name === "in" && needsProfileChoice());

  const enter = useCallback(async () => {
    setStage({ name: "starting" });
    try {
      const home = await withDeadline(async (signal) => {
        const saved = session() ?? await restoreSession();
        if (!saved?.cookie || signal.aborted) return null;
        const account = await accountRequest<Account>("me", undefined, signal);
        if (signal.aborted) return null;
        const [catalog] = await Promise.all([fetchHome(signal), connect(account, invalidateFields, signal)]);
        return catalog;
      });
      if (!home) return setStage({ name: "signed-out" });
      setHome(home);
      setStage({ name: "in" });
    } catch (error) {
      if (error instanceof AccountError && error.status === 401) setStage({ name: "signed-out" });
      else if (error instanceof ConnectionTimeout) setStage({ name: "failed", message: error.message });
      else {
        // Anything but an answer means that the site wasn't there.
        const answered = error instanceof AccountError || error instanceof RequestError || error instanceof SyntaxError;
        setStage({ name: "failed", message: explain(answered ? error : new RequestError("", 0)) });
      }
    }
  }, []);
  useEffect(() => void enter(), [enter]);

  const askToLeave = () => {
    const site = session()?.server.replace(/^https?:\/\//, "");
    Alert.alert("Sign out?", `You’re signed in to ${site}. You’ll need your sign-in key to come back, or to use another address.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => { setStage({ name: "starting" }); void leave(); } },
    ]);
  };

  const settled = fonts && stage.name !== "starting";
  useEffect(() => {
    if (settled) SplashScreen.hide();
  }, [settled]);
  if (!settled) return <View style={styles.page} />;

  return (
    <SafeAreaProvider style={styles.page}>
      <StatusBar style="light" />
      {stage.name === "signed-out" ? <SignIn onDone={enter} />
        : stage.name === "failed" ? (
          <Empty title="Can’t connect" text={stage.message}>
            <Button kind="primary" icon="replay" label="Try again" onPress={enter} />
            <Button label="Sign out" onPress={askToLeave} />
          </Empty>
        ) : choosing ? <ProfileGate />
        : (
          <Stack screenOptions={{ headerShown: false, contentStyle: styles.page }}>
            <Stack.Screen name="(tabs)" />
            {/* One film at a time: opening another from a link takes this page over. */}
            <Stack.Screen name="watch/[type]/[id]" dangerouslySingular={() => "watch"} options={{ animation: "fade", gestureEnabled: false, autoHideHomeIndicator: true }} />
          </Stack>
        )}
      <Notice />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: color.black } });
