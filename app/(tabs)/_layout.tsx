import { useContext, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, type ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Tabs, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { C, F } from '@/ui/kit/theme';
import { Glass, Icon, TabScroll, tap } from '@/ui/kit/ui';
import { useModel } from '@/core/data/model';
import { GUIDE_SEEN } from '@/screens/Guide';
import { SearchQuery } from '@/screens/Search';
import { qaScenario } from '@/dev/scenario';

const places = [
  { name: 'index', title: 'Budgets', icon: 'budgets' },
  { name: 'cycle', title: 'Cycle', icon: 'cycle' },
  { name: 'activity', title: 'Activity', icon: 'list' },
];
type BarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

function BottomBar({ state, navigation, count, query, onQuery, compact }: BarProps & {
  compact: boolean; count: number; query: string; onQuery: (value: string) => void;
}): React.JSX.Element {
  const scroll = useContext(TabScroll);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const searching = state.routes[state.index]?.name === 'search';
  const small = compact && !searching;
  const w = Math.min(510, width - insets.left - insets.right - 32);
  const progress = useSharedValue(searching ? 1 : 0);
  useEffect(() => {
    progress.set(withTiming(searching ? 1 : 0, { duration: 255 }));
    if (!searching) onQuery('');
  }, [searching, onQuery, progress]);
  const field = useAnimatedStyle(() => ({
    right: progress.get() * 70, width: 60 + (w - 130) * progress.get(),
  }));
  const tabs = useAnimatedStyle(() => ({ opacity: 1 - progress.get(), transform: [{ scale: 1 - progress.get() * 0.18 }] }));
  const cancel = useAnimatedStyle(() => ({ opacity: progress.get(), transform: [{ scale: 0.5 + progress.get() * 0.5 }] }));
  const select = (name: string): void => {
    const route = state.routes.find((r) => r.name === name);
    if (!route) return;
    tap();
    if (state.routes[state.index]?.name === name) {
      scroll?.activeScroll.current?.scrollTo({ y: 0, animated: true });
      scroll?.minimize(false);
      return;
    }
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (!event.defaultPrevented) navigation.navigate(name);
  };
  const close = (): void => {
    Keyboard.dismiss();
    tap();
    if (state.history.length > 1) navigation.goBack();
    else navigation.navigate('index');
  };
  return (
    <KeyboardAvoidingView pointerEvents="box-none" behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.wrapper}>
      <View style={{ width: w, height: 60, marginBottom: Math.max(12, insets.bottom - 8) }}>
        <Animated.View style={[styles.backdrop, { width: small ? Math.min(w - 70, 180) : w - 70, transitionProperty: 'width', transitionDuration: '220ms' }, tabs]} pointerEvents={searching ? 'none' : 'auto'} accessibilityElementsHidden={searching} importantForAccessibility={searching ? 'no-hide-descendants' : 'auto'}>
          <Glass style={styles.pill}>
            {places.map(({ name, title, icon }) => {
              const active = state.routes[state.index]?.name === name;
              const badge = name === 'activity' && count > 0;
              return (
                <Pressable key={name} onPress={() => select(name)} accessibilityRole="tab"
                  accessibilityLabel={badge ? `${title}, ${count} to check` : title} accessibilityState={{ selected: active }}
                  style={[styles.place, active && styles.selected]}>
                  <View>
                    <Icon name={icon} size={22} strong={active} />
                    {badge ? <Text style={styles.badge} maxFontSizeMultiplier={1.2}>{count > 99 ? '99+' : count}</Text> : null}
                  </View>
                  {small ? null : <Text style={styles.label} maxFontSizeMultiplier={1.35}>{title}</Text>}
                </Pressable>
              );
            })}
          </Glass>
        </Animated.View>
        {searching ? <Animated.View style={[styles.round, styles.backdrop, cancel]}>
          <Glass style={styles.pill}><Pressable style={styles.place} accessibilityRole="button" accessibilityLabel="Cancel search" onPress={close}><Icon name="close" /></Pressable></Glass>
        </Animated.View> : null}
        <Animated.View style={[styles.round, field]}>
          <Glass style={styles.pill}>
            {searching ? <>
              <View style={{ marginHorizontal: 12 }}><Icon name="search" color={C.ink2} /></View>
              <TextInput autoFocus accessibilityLabel="Search Cashflow" placeholder="Search Cashflow" placeholderTextColor={C.ink2}
                value={query} onChangeText={onQuery} autoCorrect={false} autoCapitalize="none" returnKeyType="search"
                keyboardAppearance="dark" clearButtonMode="while-editing" maxFontSizeMultiplier={1.6} style={styles.input} />
            </> : <Pressable style={styles.place} accessibilityRole="button" accessibilityLabel="Search" onPress={() => select('search')}><Icon name="search" size={25} /></Pressable>}
          </Glass>
        </Animated.View>
      </View>
    </KeyboardAvoidingView>
  );
}

export default function TabsLayout(): React.JSX.Element {
  const m = useModel();
  const router = useRouter();
  const ready = Boolean(m);
  const activeScroll = useRef<ScrollView>(null);
  const [compact, minimize] = useState(false);
  const scroll = useMemo(() => ({ activeScroll, minimize }), []);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!ready || qaScenario()) return;
    AsyncStorage.getItem(GUIDE_SEEN).then((seen) => { if (!seen) router.push('/guide'); }).catch(() => undefined);
  }, [ready, router]);
  return (
    <TabScroll.Provider value={scroll}>
      <SearchQuery.Provider value={query}>
        <Tabs backBehavior="history" screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: C.bg } }}
          tabBar={(props) => <BottomBar {...props} compact={compact} count={m?.inbox.length ?? 0} query={query} onQuery={setQuery} />}>
          {places.map(({ name, title }) => <Tabs.Screen key={name} name={name} options={{ title }} />)}
          <Tabs.Screen name="search" options={{ title: 'Search' }} />
        </Tabs>
      </SearchQuery.Provider>
    </TabScroll.Provider>
  );
}

const styles = StyleSheet.create({
  wrapper: { position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'center' },
  backdrop: { borderRadius: 30, backgroundColor: 'rgba(36,36,41,0.87)' },
  round: { position: 'absolute', top: 0, right: 0, width: 60 },
  pill: { height: 60, borderRadius: 30, flexDirection: 'row', alignItems: 'center', overflow: 'hidden', padding: 4, backgroundColor: 'rgba(25,25,30,0.82)' },
  place: { flex: 1, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', gap: 2 },
  selected: { backgroundColor: C.surface },
  label: { fontFamily: F.strong, fontSize: 12, color: C.ink },
  badge: { position: 'absolute', top: -4, left: 17, minWidth: 17, paddingHorizontal: 4, borderRadius: 10, overflow: 'hidden', color: '#fff', backgroundColor: '#db3848', fontFamily: F.strong, textAlign: 'center', fontSize: 12, lineHeight: 17 },
  input: { flex: 1, minHeight: 50, color: C.ink, fontFamily: F.body, fontSize: 17, marginRight: 8 },
});
