import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { TitleSummary } from "#shared/types";
import { imgUrl, playLabel } from "#web/components/ui";
import { resumePoint } from "#web/core/store";
import { color, PAD } from "@/theme";
import { paths } from "./cards";
import { useStore } from "./hooks";
import { ListButton, Metadata, TitleArt } from "./title";
import { Button, T } from "./ui";

/** The title at the top of a page, lighting the rest of it with its own colours. */
export function Hero({ item }: { item: TitleSummary }) {
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  const resume = useStore(() => resumePoint(item.mediaType, item.id));
  const upright = height > width;
  // The title goes on top of the picture, so not one that has it printed on, as most posters do.
  const poster = upright ? item.plainPosterPath : null;
  const path = poster ?? item.backdropPath ?? item.posterPath;
  const tall = upright ? Math.min(width * 1.32, height * 0.72) : Math.max(320, height * 0.8);
  return (
    <View style={{ minHeight: tall }}>
      {path && (
        <>
          <Image source={imgUrl(path, "w300")} blurRadius={60} contentFit="cover" style={[styles.glow, { height: tall * 1.35 }]} />
          <Image
            source={imgUrl(path, upright ? "w780" : "w1280")} contentFit="cover" contentPosition={poster ? "top" : "center"} transition={350}
            style={[StyleSheet.absoluteFill, { height: tall }]}
          />
        </>
      )}
      <LinearGradient
        colors={["rgba(0,0,0,0.6)", "transparent", "rgba(0,0,0,0.2)", "rgba(0,0,0,0.85)", color.black]}
        locations={[0, 0.18, 0.32, 0.66, 1]} style={[StyleSheet.absoluteFill, { height: tall * 1.36 }]}
      />
      <View style={[styles.copy, { minHeight: tall, marginLeft: left, marginRight: right }]}>
        <TitleArt item={item} center />
        <Metadata item={item} center />
        <T numberOfLines={2} style={styles.text}>{item.overview}</T>
        <View style={styles.actions}>
          <Button
            kind="primary" icon="play" label={playLabel(resume, true)} style={styles.main}
            onPress={() => router.push(paths.watch(item, resume?.season, resume?.episode))}
          />
          <Button icon="info" label="Info" onPress={() => router.push(paths.title(item))} />
          <ListButton item={item} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  glow: { position: "absolute", left: 0, right: 0, top: 0, opacity: 0.5 },
  copy: { justifyContent: "flex-end", alignItems: "center", gap: 12, paddingHorizontal: PAD, paddingBottom: 26, paddingTop: 110 },
  text: { textAlign: "center", maxWidth: 520 },
  actions: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, alignSelf: "stretch" },
  main: { flexShrink: 1, minWidth: 104 },
});
