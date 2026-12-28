import { Stack, useNavigation, useRouter, type NativeStackNavigationProp } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import type { SearchBarCommands } from "react-native-screens";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SearchResponse } from "#shared/types";
import { explain, fetchSearch, isAbort } from "#web/core/api";
import { genreIndex, genreMatch, remember } from "#web/core/catalog";
import { forgetSearch, recentSearches, rememberSearch } from "#web/core/store";
import { Grid, keyOf } from "@/components/cards";
import { useStore } from "@/components/hooks";
import { BackBar } from "@/components/page";
import { Chip, Empty, Icon, Loading, RoundButton, T } from "@/components/ui";
import { color, font, PAD, RADIUS } from "@/theme";

export default function Search() {
  const router = useRouter();
  const navigation = useNavigation<NativeStackNavigationProp<{ search: undefined }>>();
  const search = useRef<SearchBarCommands>(null);
  const { bottom } = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ query: string; data?: SearchResponse; error?: string } | null>(null);
  const recent = useStore(recentSearches);
  const query = text.trim();

  useEffect(() => {
    if (Platform.OS !== "ios") return;
    // UIKit can focus the field once the navigation bar has finished its transition.
    return navigation.addListener("transitionEnd", ({ data }) => {
      if (!data.closing) search.current?.focus();
    });
  }, [navigation]);

  useEffect(() => {
    if (query.length < 2) return setFound(null);
    const abort = new AbortController();
    const timer = setTimeout(() => {
      fetchSearch(query, abort.signal)
        .then((data) => { remember(data.results); setFound({ query, data }); })
        .catch((error) => { if (!abort.signal.aborted && !isAbort(error)) setFound({ query, error: explain(error) }); });
    }, 250);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [query]);

  const items = useMemo(() => {
    if (!found?.data) return [];
    const all = [...found.data.results, ...(genreMatch(found.query)?.items ?? [])];
    return [...new Map(all.map((item) => [keyOf(item), item])).values()];
  }, [found]);

  const start = (
    <View style={styles.start}>
      {recent.length > 0 && (
        <View style={styles.group}>
          <T kind="heading">Recent searches</T>
          {recent.map((entry) => (
            <View key={entry} style={styles.recent}>
              <Pressable accessibilityRole="button" onPress={() => { search.current?.setText(entry); setText(entry); }} style={styles.recentText}>
                <Icon name="recent" tint={color.muted} /><T tint={color.white} numberOfLines={1}>{entry}</T>
              </Pressable>
              <RoundButton plain icon="close" label={`Forget ${entry}`} onPress={() => forgetSearch(entry)} />
            </View>
          ))}
        </View>
      )}
      <View style={styles.group}>
        <T kind="heading">Genres</T>
        <View style={styles.genres}>
          {genreIndex().map(({ name, href }) => <Chip key={name} label={name} onPress={() => router.push(href as "/browse/[id]")} />)}
        </View>
      </View>
    </View>
  );
  const people = found?.data?.people ?? [];
  const waiting = query.length >= 2 && found?.query !== query;
  return (
    <View style={styles.page}>
      {Platform.OS === "ios" ? (
        <Stack.SearchBar
          ref={search} placeholder="Titles, people, genres" autoCapitalize="none" placement="stacked"
          hideWhenScrolling={false} hideNavigationBar={false} obscureBackground={false}
          onChangeText={({ nativeEvent }) => setText(nativeEvent.text)}
          onSearchButtonPress={({ nativeEvent }) => { rememberSearch(nativeEvent.text); search.current?.blur(); }}
          onBlur={() => items.length && rememberSearch(query)}
        />
      ) : (
        <BackBar>
          <TextInput
            autoFocus value={text} onChangeText={setText} onSubmitEditing={() => rememberSearch(query)} onBlur={() => items.length && rememberSearch(query)}
            accessibilityLabel="Search titles" placeholder="Titles, people, genres" placeholderTextColor={color.muted}
            autoCorrect={false} returnKeyType="search" clearButtonMode="while-editing" style={styles.input}
          />
        </BackBar>
      )}
      <Grid
        items={query.length < 2 ? [] : items} bottom={bottom}
        header={query.length < 2 ? start : people.length > 0 ? (
          <View style={[styles.genres, styles.people]}>
            {people.map((person) => <Chip key={person.id} label={person.name} onPress={() => router.push(`/library/person/${person.id}`)} />)}
          </View>
        ) : undefined}
        empty={query.length < 2 ? undefined : waiting ? <Loading />
          : found?.error ? <Empty title="Search didn’t work" text={found.error} />
          : <Empty title={`Nothing found for “${query}”`} text="Check the spelling, or try a genre." />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.black },
  input: {
    flex: 1, minHeight: 44, paddingHorizontal: 14, borderRadius: RADIUS, backgroundColor: color.raised, color: color.white,
    fontFamily: font.regular, fontSize: 16,
  },
  start: { padding: PAD, gap: 30 },
  group: { gap: 12 },
  recent: { flexDirection: "row", alignItems: "center" },
  recentText: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  genres: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  people: { paddingHorizontal: PAD, paddingVertical: 10 },
});
