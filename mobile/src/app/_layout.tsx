import { Downloads } from "@/components/downloads";
import { syncDownloads } from "@/core/library";
import { Archivo_400Regular } from "@expo-google-fonts/archivo/400Regular";
import { Archivo_600SemiBold } from "@expo-google-fonts/archivo/600SemiBold";
import { Archivo_800ExtraBold } from "@expo-google-fonts/archivo/800ExtraBold";
import { ArchivoNarrow_700Bold } from "@expo-google-fonts/archivo-narrow/700Bold";
import { useFonts } from "expo-font";
import { DarkTheme, Stack, ThemeProvider } from "expo-router";
import { getFocusedRouteNameFromRoute } from "expo-router/react-navigation";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { Alert, Platform, StyleSheet, View } from "react-native";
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
import { restoreSession, session, saveSession } from "@/core/session";
import { ProfileGate } from "@/screens/ProfileGate";
import { SignIn } from "@/screens/SignIn";
import { color, font } from "@/theme";

void SplashScreen.preventAutoHideAsync();

const ios = Platform.OS === "ios";
export const unstable_settings = { anchor: "(tabs)" };

const tabTitles: Record<string, string> = {
  index: "STRELUXE", movies: "Movies", tv: "TV Shows", new: "New & Popular", "my-list": "My List",
};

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
        if (!signal.aborted && saved.offlineAccount !== (account.kids ? undefined : account.id)) await saveSession({...saved,offlineAccount:account.kids ? undefined : account.id});
        if (signal.aborted) return null;
        const [catalog] = await Promise.all([fetchHome(signal), connect(account, invalidateFields, signal)]);
        return catalog;
      });
      if (!home) return setStage({ name: "signed-out" });
      syncDownloads();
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
            <Downloads offline />
            <Button label="Sign out" onPress={askToLeave} />
          </Empty>
        ) : choosing ? <ProfileGate />
        : (
          <ThemeProvider value={DarkTheme}>
            <Stack screenOptions={{ headerShown: ios, headerBackButtonDisplayMode: "minimal", headerTintColor: color.white, contentStyle: styles.page }}>
              <Stack.Screen name="(tabs)" options={({ route }) => {
                const tab = getFocusedRouteNameFromRoute(route) ?? "index";
                return {
                  title: tabTitles[tab],
                  headerTransparent: true,
                  headerTitleStyle: tab === "index" ? { fontFamily: font.narrow, fontSize: 24, color: color.red } : undefined,
                };
              }} />
              <Stack.Screen name="profiles" options={{
                headerShown: false,
                ...(ios && { presentation: "formSheet", sheetAllowedDetents: [0.5, 1], sheetGrabberVisible: true }),
              }} />
              <Stack.Screen name="search" options={{ title: "Search" }} />
              <Stack.Screen name="title/[type]/[id]" options={{ title: "", headerTransparent: true }} />
              {/* One film at a time: opening another from a link takes this page over. */}
              <Stack.Screen name="watch/[type]/[id]" dangerouslySingular={() => "watch"} options={{
                headerShown: false, statusBarHidden: true, animation: "fade", gestureEnabled: false, autoHideHomeIndicator: true,
              }} />
            </Stack>
          </ThemeProvider>
        )}
      <Notice />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: color.black } });
