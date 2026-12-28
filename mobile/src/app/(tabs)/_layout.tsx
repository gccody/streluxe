import { Tabs } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { color, font } from "@/theme";

/** The website's own pictures for these pages (src/app/App.tsx). */
const icons = {
  index: "M12 3 3 10.5V21h6.5v-6h5v6H21V10.5z",
  movies: "M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm1 2v2h2V6zm0 5v2h2v-2zm0 5v2h2v-2zM17 6v2h2V6zm0 5v2h2v-2zm0 5v2h2v-2zM9 6v5h6V6zm0 7v5h6v-5z",
  tv: "M3 5h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-6v2H9v-2H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm1 2v9h16V7z",
  new: "M13.5.7s.7 2.6.7 4.8c0 2-1.3 3.7-3.4 3.7-2 0-3.6-1.7-3.6-3.7v-.4A13.6 13.6 0 0 0 4 14a8 8 0 1 0 16 0c0-5.4-2.6-10.2-6.5-13.3zM11.7 19a3.2 3.2 0 0 1-3.2-3.1c0-1.7 1-2.8 2.8-3.2 1.8-.3 3.6-1.2 4.6-2.5.4 1.3.6 2.6.6 4a4.8 4.8 0 0 1-4.8 4.8z",
  "my-list": "M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z",
};
const tabs: [keyof typeof icons, string][] = [
  ["index", "Home"], ["movies", "Movies"], ["tv", "TV"], ["new", "New"], ["my-list", "My List"],
];

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: color.black },
        tabBarStyle: { backgroundColor: "#0b0b0b", borderTopColor: color.line },
        tabBarActiveTintColor: color.white,
        tabBarInactiveTintColor: color.muted,
        tabBarLabelStyle: { fontFamily: font.semibold, fontSize: 11 },
      }}
    >
      {tabs.map(([name, title]) => (
        <Tabs.Screen
          key={name} name={name}
          options={{
            title,
            tabBarIcon: ({ color: tint }) => (
              <Svg viewBox="0 0 24 24" width={23} height={23}><Path fill={tint as string} fillRule="evenodd" d={icons[name]} /></Svg>
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
