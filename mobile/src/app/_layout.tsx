import { Archivo_400Regular } from "@expo-google-fonts/archivo/400Regular";
import { Archivo_600SemiBold } from "@expo-google-fonts/archivo/600SemiBold";
import { Archivo_800ExtraBold } from "@expo-google-fonts/archivo/800ExtraBold";
import { ArchivoNarrow_700Bold } from "@expo-google-fonts/archivo-narrow/700Bold";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AccountError, accountRequest, connect, type Account } from "#web/core/account";
import { explain, fetchHome } from "#web/core/api";
import { setHome } from "#web/core/catalog";
import { invalidateFields, needsProfileChoice } from "#web/core/store";
import { useStore } from "@/components/hooks";
import { Notice } from "@/components/notice";
import { Button, Empty } from "@/components/ui";
import { restoreSession } from "@/core/session";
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
    try {
      const saved = await restoreSession();
      if (!saved?.cookie) return setStage({ name: "signed-out" });
      const account = await accountRequest<Account>("me");
      const [home] = await Promise.all([fetchHome(), connect(account, invalidateFields)]);
      setHome(home);
      setStage({ name: "in" });
    } catch (error) {
      if (error instanceof AccountError && error.status === 401) setStage({ name: "signed-out" });
      else setStage({ name: "failed", message: explain(error) });
    }
  }, []);
  useEffect(() => void enter(), [enter]);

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
            <Button kind="primary" icon="replay" label="Try again" onPress={() => { setStage({ name: "starting" }); void enter(); }} />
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
