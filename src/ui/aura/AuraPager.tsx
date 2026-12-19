import { useRef, useState, type ReactNode } from 'react';
import { type FlatList, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { Easing, Keyframe, LayoutAnimationConfig, LinearTransition, useAnimatedScrollHandler, useAnimatedStyle, useDerivedValue, useSharedValue, useReducedMotion, interpolate, Extrapolation } from 'react-native-reanimated';
import { Aura } from './Aura';
import { MOODS, type Mood } from './moods';
import { HeatNumber } from './ThermalNumber';
import { auraFonts, bigAmount } from './type';

// an older dot grows in as you go back and shrinks away the same way as you come forward
const DOT_IN = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.4 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: Easing.bezier(0.23, 1, 0.32, 1) },
}).duration(320);
const DOT_OUT = new Keyframe({
  0: { opacity: 1, transform: [{ scale: 1 }] },
  100: { opacity: 0, transform: [{ scale: 0.4 }], easing: Easing.bezier(0.23, 1, 0.32, 1) },
}).duration(260);
const DOT_MOVE = LinearTransition.duration(320).easing(Easing.bezier(0.23, 1, 0.32, 1));

export type AuraPage = {
  key: string;
  navigationLabel?: string;
  mood: Mood;
  label: string;
  /** Shown left of the label, e.g. the shared mark. */
  labelMark?: ReactNode;
  amountMinor: number;
  /** "+" for money in. */
  sign?: '+';
  line: string;
  subline?: string;
  bars?: { label: string; share: number }[];
};

type Props = {
  pages: readonly AuraPage[];
  height: number;
  /** Drawn over the aura at the top, e.g. the screen header. */
  header?: ReactNode;
  unit?: string;
  navigation?: { currentIndex: number; onChange: (page: AuraPage) => void };
};

/** A full-width pager of money screens over one aura that morphs with the swipe. */
export function AuraPager({ pages, height: requestedHeight, header, unit = 'kr.', navigation }: Props): React.JSX.Element {
  const { width: screenWidth, fontScale } = useWindowDimensions();
  const minHeight = header ? 480 : 210;
  const height = Math.max(requestedHeight, minHeight + Math.round(220 * Math.min(0.5, Math.max(0, fontScale - 1))));
  const [width, setWidth] = useState(screenWidth);
  const initial = navigation?.currentIndex ?? 0;
  const [index, setIndex] = useState(initial);
  const list = useRef<FlatList<AuraPage>>(null);
  const active = useRef(initial);
  const reduce = useReducedMotion();
  const x = useSharedValue(initial);
  const position = useDerivedValue(() => x.value);
  const onScroll = useAnimatedScrollHandler((event) => {
    if (width) x.value = event.contentOffset.x / width;
  });

  const select = (next: number): void => {
    const page = pages[next];
    if (!page || next === active.current) return;
    active.current = next;
    setIndex(next);
    navigation?.onChange(page);
    Haptics.selectionAsync().catch(() => undefined);
  };
  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>): void => {
    select(Math.round(event.nativeEvent.contentOffset.x / width));
  };

  // one dot older than the furthest of where it opened and where you are
  const firstDot = Math.max(Math.min(initial, index) - 1, 0);
  const dotStart = Math.max(firstDot, Math.min(index - 3, pages.length - 7));
  const dotEnd = Math.min(pages.length, dotStart + 7);
  return (
    <View style={{ height }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <Aura moods={pages.map((page) => page.mood)} position={position} style={StyleSheet.absoluteFill} />
      {pages.length === 1 && pages[0] ? (
        <AuraPageView page={pages[0]} width={width} height={height} unit={unit} index={0} position={position} compact={!header} active />
      ) : (
        <Animated.FlatList
          ref={list}
          data={pages}
          renderItem={({ item, index: i }) => (
            <View accessibilityElementsHidden={i !== index} importantForAccessibility={i === index ? 'auto' : 'no-hide-descendants'}>
              <AuraPageView page={item} width={width} height={height} unit={unit} index={i} position={position} active={i === index} />
            </View>
          )}
          extraData={index}
          keyExtractor={(page) => page.key}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          initialScrollIndex={initial}
          initialNumToRender={3}
          windowSize={5}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onMomentumScrollEnd={settle}
        />
      )}
      {pages.length > 1 ? (
        <View style={styles.dots} pointerEvents="box-none">
          <LayoutAnimationConfig skipEntering>
          {pages.slice(dotStart, dotEnd).map((page, i) => {
            const target = dotStart + i;
            return (
              <Animated.View key={page.key} entering={reduce ? undefined : DOT_IN} exiting={reduce ? undefined : DOT_OUT} layout={reduce ? undefined : DOT_MOVE}>
              <Pressable style={styles.dotButton} accessibilityRole="button"
                accessibilityLabel={page.navigationLabel ?? page.label} accessibilityState={{ selected: target === index }}
                onPress={() => {
                  if (target === active.current) return;
                  list.current?.scrollToOffset({ offset: target * width, animated: !reduce });
                  if (reduce) x.value = target;
                  select(target);
                }}>
                <Dot i={target} position={position} ink={MOODS[pages[index]?.mood ?? 'calm'].ink} />
              </Pressable>
              </Animated.View>
            );
          })}
          </LayoutAnimationConfig>
        </View>
      ) : null}
      {header ? <View style={styles.header} pointerEvents="box-none">{header}</View> : null}
    </View>
  );
}

function AuraPageView({ page, width, height, unit, index, position, compact = false, active }: {
  compact?: boolean; active: boolean;
  page: AuraPage; width: number; height: number; unit: string; index: number; position: ReturnType<typeof useDerivedValue<number>>;
}) {
  const { fontScale } = useWindowDimensions();
  const ink = MOODS[page.mood].ink;
  const amount = `${page.sign ?? ''}${bigAmount(page.amountMinor)}`;
  const size = Math.min(width * (compact ? 0.26 : 0.32), 140);
  // the number softens and drifts as it leaves, like the prototype
  const leave = useAnimatedStyle(() => {
    const d = Math.abs(position.value - index);
    return {
      opacity: interpolate(d, [0, 0.6], [1, 0], Extrapolation.CLAMP),
      transform: [{ translateX: interpolate(position.value - index, [-1, 0, 1], [-width * 0.18, 0, width * 0.18], Extrapolation.CLAMP) }],
    };
  });

  return (
    <View style={[styles.page, compact && styles.compact, { width, height }]} accessible accessibilityLabel={`${page.label}. ${amount} ${unit}. ${page.line ? `${page.line}. ` : ''}${page.subline ?? ''}`}>
      <Animated.View style={[styles.mid, compact && { marginTop: 0 }, leave]}>
        <View style={styles.labelRow}>
          {page.labelMark}
          <Text maxFontSizeMultiplier={1.4} style={[styles.label, { color: ink }]}>{page.label}</Text>
        </View>
        <View style={styles.numberRow}>
          {/* the italic slant has room inside the canvas; it shrinks to leave space for the unit */}
          <HeatNumber text={amount} size={size} maxWidth={width - 56 - 36 * Math.min(1.4, fontScale)} ink={ink} active={active} />
          <Text maxFontSizeMultiplier={1.4} style={[styles.unit, { color: ink }]}>{unit}</Text>
        </View>
        {page.line ? <Text maxFontSizeMultiplier={1.4} style={[styles.line, { color: ink }]}>{page.line}</Text> : null}
        {page.subline ? <Text maxFontSizeMultiplier={1.4} style={[styles.subline, { color: ink }]}>{page.subline}</Text> : null}
      </Animated.View>
      {page.bars ? (
        <Animated.View style={[styles.bars, leave]}>
          {page.bars.map((bar) => (
            <View key={bar.label} style={styles.barBlock}>
              <View style={styles.barText}>
                <Text maxFontSizeMultiplier={1.4} style={[styles.barLabel, { color: ink }]}>{bar.label}</Text>
                <Text maxFontSizeMultiplier={1.4} style={[styles.barLabel, { color: ink }]}>{Math.round(bar.share * 100)}%</Text>
              </View>
              <View style={[styles.track, { backgroundColor: ink === '#FFFFFF' ? 'rgba(255,255,255,0.22)' : 'rgba(20,20,20,0.18)' }]}>
                <View style={[styles.fill, { backgroundColor: ink, width: `${Math.min(100, Math.max(0, bar.share * 100))}%` }]} />
              </View>
            </View>
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

function Dot({ i, position, ink }: { i: number; position: ReturnType<typeof useDerivedValue<number>>; ink: string }) {
  const style = useAnimatedStyle(() => {
    const near = Math.max(0, 1 - Math.abs(position.value - i));
    return { width: 7 + near * 13, opacity: 0.35 + near * 0.65 };
  });
  return <Animated.View style={[styles.dot, { backgroundColor: ink }, style]} />;
}

const styles = StyleSheet.create({
  header: { position: 'absolute', top: 0, left: 0, right: 0 },
  page: { justifyContent: 'center', paddingHorizontal: 28, paddingTop: 96, paddingBottom: 48 },
  compact: { paddingTop: 20, paddingBottom: 20 },
  mid: { alignItems: 'center', marginTop: -24 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  label: { fontFamily: auraFonts.label, fontSize: 17, opacity: 0.88 },
  numberRow: { flexDirection: 'row', alignItems: 'flex-end', maxWidth: '100%' },
  unit: { fontFamily: auraFonts.numberUnit, fontSize: 20, marginLeft: -4, marginBottom: 14 },
  line: { fontFamily: auraFonts.line, fontSize: 21, marginTop: 14, textAlign: 'center' },
  subline: { fontFamily: auraFonts.label, fontSize: 14, opacity: 0.82, marginTop: 4, textAlign: 'center' },
  bars: { position: 'absolute', left: 48, right: 48, bottom: 44, gap: 12 },
  barBlock: { gap: 6 },
  barText: { flexDirection: 'row', justifyContent: 'space-between' },
  barLabel: { fontFamily: auraFonts.bodyStrong, fontSize: 13, opacity: 0.92 },
  track: { height: 8, borderRadius: 8, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 8 },
  // full width, so the row re-centres by moving its dots rather than jumping as a whole
  dots: { position: 'absolute', bottom: 4, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center' },
  dotButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { height: 7, borderRadius: 7 },
});
