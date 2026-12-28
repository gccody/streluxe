import { Stack, useRouter } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { activeProfile, profiles } from "#web/core/store";
import { useStore } from "@/components/hooks";
import { color } from "@/theme";

const tabs = [
  ["index", "Home", "house", "house.fill"],
  ["movies", "Movies", "film", "film.fill"],
  ["tv", "TV", "tv", "tv.fill"],
  ["new", "New", "flame", "flame.fill"],
  ["my-list", "My List", "bookmark", "bookmark.fill"],
] as const;

export default function TabLayout() {
  const router = useRouter();
  const profile = useStore(activeProfile);
  const several = useStore(() => profiles().length > 1);
  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="magnifyingglass" accessibilityLabel="Search" onPress={() => router.push("/search")} />
        <Stack.Toolbar.Menu icon="person.crop.circle" title={profile.name} accessibilityLabel={`${profile.name}, profile and settings`}>
          {several && (
            <Stack.Toolbar.MenuAction icon="person.2" onPress={() => router.push("/profiles")}>Switch profile</Stack.Toolbar.MenuAction>
          )}
          <Stack.Toolbar.MenuAction icon="gearshape" onPress={() => router.push("/settings")}>Settings</Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <NativeTabs tintColor={color.white}>
        {tabs.map(([name, title, icon, selected]) => (
          <NativeTabs.Trigger
            key={name} name={name} contentStyle={{ backgroundColor: color.black }}
            disableAutomaticContentInsets={name !== "my-list"}
          >
            <NativeTabs.Trigger.Label>{title}</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon sf={{ default: icon, selected }} />
          </NativeTabs.Trigger>
        ))}
      </NativeTabs>
    </>
  );
}
