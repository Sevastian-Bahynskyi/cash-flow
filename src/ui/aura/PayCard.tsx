import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { LinearGradient } from 'expo-linear-gradient';
import { Group, LinearGradient as SkLinear, RadialGradient, Rect, vec } from '@shopify/react-native-skia';
import Nfc from 'lucide-react-native/icons/nfc';
import { PARTNER } from '@/core/partner';
import type { PaymentCardRow } from '@/core/data/types';
import { C, F } from '@/ui/kit/theme';
import { Btn, Icon, Seg, tap } from '@/ui/kit/ui';
import { Aura } from './Aura';
import { MOODS, type Mood } from './moods';

export type Owner = 'me' | 'partner';
// unknown sits between mine and Anna's, so claiming a card morphs straight to its colours
const PALETTE: Mood[] = ['calm', 'glass', 'shared'];
const slot = (o: PaymentCardRow['owner']): number => (o === 'me' ? 0 : o === 'partner' ? 2 : 1);
const SPRING = { duration: 400, dampingRatio: 0.8 } as const;
const FLIP = { duration: 720, dampingRatio: 0.78 } as const;
const TILT = 11;
const clamp = (v: number): number => { 'worklet'; return Math.min(1, Math.max(0, v)); };

/** A real-looking card: an aura surface that tilts under the finger and flips to say whose it is. */
export function PayCard({ card, index, w, onSave, startFlipped }: {
  card: PaymentCardRow; index: number; w: number; onSave: (owner: Owner, label: string | null) => Promise<boolean>; startFlipped?: boolean;
}) {
  const { fontScale } = useWindowDimensions();
  const h = Math.max(Math.round(w / 1.586), fontScale > 1.3 ? 300 : 218);
  const reduce = useReducedMotion();
  const [flipped, setFlipped] = useState(!!startFlipped);
  const [owner, setOwner] = useState<Owner>(card.owner ?? 'me');
  const [label, setLabel] = useState(card.label ?? '');
  const [busy, setBusy] = useState(false);
  const flip = useSharedValue(startFlipped ? 1 : 0);
  const enter = useSharedValue(0);
  const mood = useSharedValue(slot(card.owner));
  const rx = useSharedValue(0);
  const ry = useSharedValue(0);
  const px = useSharedValue(0.25);
  const py = useSharedValue(0.15);
  const lit = useSharedValue(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { enter.set(withDelay(90 + index * 85, withSpring(1, { duration: 900, dampingRatio: 0.86 }))); }, []);
  useEffect(() => { mood.set(withTiming(slot(card.owner), { duration: 1100 })); }, [card.owner, mood]);

  const turn = (to: boolean): void => {
    if (to) { setOwner(card.owner ?? 'me'); setLabel(card.label ?? ''); tap(); }
    setFlipped(to);
    flip.set(reduce ? withTiming(to ? 1 : 0, { duration: 220 }) : withSpring(to ? 1 : 0, FLIP));
  };
  const save = async (): Promise<void> => {
    setBusy(true);
    const ok = await onSave(owner, label.trim() || null);
    setBusy(false);
    if (ok) turn(false);
  };

  const aim = (x: number, y: number): void => {
    'worklet';
    const ux = clamp(x / w), uy = clamp(y / h);
    px.set(withSpring(ux, SPRING)); py.set(withSpring(uy, SPRING));
    if (reduce) return;
    ry.set(withSpring((ux - 0.5) * 2 * TILT, SPRING));
    rx.set(withSpring((0.5 - uy) * 2 * TILT, SPRING));
  };
  // sideways drags tilt; vertical ones stay with the list's scroll
  const pan = Gesture.Pan().enabled(!flipped).activeOffsetX([-8, 8]).failOffsetY([-12, 12])
    .onBegin((e) => { lit.set(withTiming(1, { duration: 180 })); aim(e.x, e.y); })
    .onUpdate((e) => aim(e.x, e.y))
    .onFinalize(() => {
      lit.set(withTiming(0, { duration: 500 }));
      rx.set(withSpring(0, SPRING)); ry.set(withSpring(0, SPRING));
      px.set(withSpring(0.25, SPRING)); py.set(withSpring(0.15, SPRING));
    });
  const press = Gesture.Tap().enabled(!flipped).onEnd(() => scheduleOnRN(turn, true));

  const enterSt = useAnimatedStyle(() => {
    const e = enter.get();
    return reduce ? { opacity: e } : { opacity: clamp(e * 1.5), transform: [{ perspective: 900 }, { translateY: (1 - e) * 56 }, { rotateX: `${(1 - e) * 14}deg` }] };
  });
  // the card lifts a little at the middle of the flip
  const tiltSt = useAnimatedStyle(() => ({ transform: [{ perspective: 900 }, { rotateX: `${rx.get()}deg` }, { rotateY: `${ry.get()}deg` }, { scale: 1 + (reduce ? 0 : 0.045 * Math.sin(Math.PI * clamp(flip.get()))) }] }));
  const frontSt = useAnimatedStyle(() => (reduce ? { opacity: 1 - flip.get() } : { transform: [{ perspective: 900 }, { rotateY: `${flip.get() * 180}deg` }] }));
  const backSt = useAnimatedStyle(() => (reduce ? { opacity: flip.get() } : { transform: [{ perspective: 900 }, { rotateY: `${flip.get() * 180 - 180}deg` }] }));

  const spot = useDerivedValue(() => vec(px.get() * w, py.get() * h));
  const spotOp = useDerivedValue(() => 0.35 + 0.65 * lit.get());
  const sheenA = useDerivedValue(() => vec(w * (px.get() - 0.7), 0));
  const sheenB = useDerivedValue(() => vec(w * (px.get() + 0.3), h));

  const spec = MOODS[PALETTE[slot(card.owner)]!];
  const ink = spec.ink;
  const soft = ink === '#FFFFFF' ? 'rgba(255,255,255,0.7)' : 'rgba(20,20,20,0.62)';
  const pill = ink === '#FFFFFF' ? 'rgba(255,255,255,0.16)' : 'rgba(20,20,20,0.1)';
  const bank = card.bank ? card.bank[0]!.toUpperCase() + card.bank.slice(1) : 'Card';
  const whose = card.owner === 'me' ? 'Yours' : card.owner === 'partner' ? `${PARTNER}’s` : 'Not set';

  return (
    <Animated.View style={enterSt}>
      <GestureDetector gesture={Gesture.Simultaneous(pan, press)}>
        <Animated.View style={[{ width: w, height: h }, tiltSt]}>
          <Animated.View style={[st.face, frontSt]} accessibilityElementsHidden={flipped} pointerEvents={flipped ? 'none' : 'auto'}
            accessible accessibilityRole="button" accessibilityLabel={`Card ending ${card.suffix}, ${bank}, ${whose}`} accessibilityHint="Opens the card to say whose it is" onAccessibilityTap={() => turn(true)}>
            <Aura moods={PALETTE} position={mood} style={StyleSheet.absoluteFill}>
              <Group opacity={spotOp} blendMode="screen">
                <Rect x={0} y={0} width={w} height={h}>
                  <RadialGradient c={spot} r={w * 0.8} colors={['rgba(255,255,255,0.42)', 'rgba(255,255,255,0.1)', 'rgba(255,255,255,0)']} positions={[0, 0.3, 1]} />
                </Rect>
              </Group>
              <Rect x={0} y={0} width={w} height={h} blendMode="overlay">
                <SkLinear start={sheenA} end={sheenB} colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.28)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0.12)', 'rgba(255,255,255,0)']} positions={[0.3, 0.42, 0.52, 0.6, 0.7]} />
              </Rect>
            </Aura>
            <View style={st.edge} pointerEvents="none" />
            <View style={st.row}>
              <Text maxFontSizeMultiplier={1.4} style={[st.bank, { color: ink }]} numberOfLines={1}>{bank}</Text>
              <View style={[st.badge, { backgroundColor: pill }]}>
                <Text maxFontSizeMultiplier={1.4} style={[st.badgeText, { color: ink }]}>{whose}</Text>
              </View>
            </View>
            <View style={[st.row, { justifyContent: 'flex-start', gap: 12 }]}>
              <Chip />
              <Nfc size={24} color={soft} strokeWidth={1.8} />
            </View>
            <View style={[st.row, { alignItems: 'flex-end' }]}>
              <View style={{ flexShrink: 1 }}>
                <Text maxFontSizeMultiplier={1.4} style={[st.small, { color: soft }]} numberOfLines={1}>{card.owner ? card.label ?? `${card.seen_count} ${card.seen_count === 1 ? 'payment' : 'payments'}` : 'Whose is this? Tap to say'}</Text>
                <Text maxFontSizeMultiplier={1.4} style={[st.num, { color: ink }]}><Text maxFontSizeMultiplier={1.4} style={[st.dots, { color: soft }]}>••••  </Text>{card.suffix}</Text>
              </View>
              {card.owner && card.label ? <Text maxFontSizeMultiplier={1.4} style={[st.small, { color: soft }]}>{card.seen_count}×</Text> : null}
            </View>
          </Animated.View>

          <Animated.View style={[st.face, st.back, backSt]} accessibilityElementsHidden={!flipped} pointerEvents={flipped ? 'auto' : 'none'}>
            <View style={st.edge} pointerEvents="none" />
            <View style={st.stripe} />
            <View style={st.backBody}>
              <Text maxFontSizeMultiplier={1.4} style={[st.small, { color: C.ink3 }]}>Whose is {bank} •••• {card.suffix}?</Text>
              <View style={[st.row, { alignItems: 'center' }]}>
                <Seg value={owner} onChange={setOwner} options={[['me', 'Mine'], ['partner', `${PARTNER}’s`]]} />
                <Pressable onPress={() => turn(false)} hitSlop={10} style={st.close} accessibilityRole="button" accessibilityLabel="Close">
                  <Icon name="close" size={18} color={C.ink2} strong />
                </Pressable>
              </View>
              <View style={[st.row, { gap: 8 }]}>
                <TextInput accessibilityLabel="Card nickname" value={label} onChangeText={setLabel} placeholder={`Nickname for •••• ${card.suffix}`} placeholderTextColor={C.ink3} maxLength={24}
                  returnKeyType="done" onSubmitEditing={() => void save()} style={st.input} />
                <Btn label="Save" busy={busy} onPress={() => void save()} />
              </View>
            </View>
          </Animated.View>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

/** The contact chip: brushed gold with its pad lines. */
function Chip() {
  return (
    <View style={st.chip}>
      <LinearGradient colors={['#F3E4B0', '#B8995A', '#EBD9A0', '#9C7F45', '#E2CD8F']} locations={[0, 0.3, 0.5, 0.75, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={[st.pad, { top: '33%', left: 0, right: 0, height: 1 }]} />
      <View style={[st.pad, { top: '66%', left: 0, right: 0, height: 1 }]} />
      <View style={[st.pad, { left: '50%', top: 0, bottom: 0, width: 1 }]} />
      <View style={st.core} />
    </View>
  );
}

const st = StyleSheet.create({
  face: { ...StyleSheet.absoluteFillObject, borderRadius: 18, overflow: 'hidden', padding: 18, justifyContent: 'space-between', backfaceVisibility: 'hidden' },
  back: { backgroundColor: '#1A1B20', padding: 0, justifyContent: 'flex-start' },
  edge: { ...StyleSheet.absoluteFillObject, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.22)' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bank: { fontFamily: F.title, fontSize: 22, flexShrink: 1 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5 },
  badgeText: { fontFamily: F.strong, fontSize: 13 },
  small: { fontFamily: F.label, fontSize: 13, marginBottom: 2 },
  num: { fontFamily: F.num, fontSize: 30, letterSpacing: 1.5, fontVariant: ['tabular-nums'] },
  dots: { fontSize: 18, letterSpacing: 3 },
  chip: { width: 46, height: 35, borderRadius: 8, overflow: 'hidden' },
  pad: { position: 'absolute', backgroundColor: 'rgba(84,62,22,0.38)' },
  core: { position: 'absolute', left: '30%', right: '30%', top: '24%', bottom: '24%', borderRadius: 4, borderWidth: 1, borderColor: 'rgba(84,62,22,0.38)', backgroundColor: '#D9C27F' },
  stripe: { height: 30, marginTop: 16, backgroundColor: '#050506' },
  backBody: { flex: 1, padding: 14, justifyContent: 'space-evenly' },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.surface3, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, fontFamily: F.body, fontSize: 16, color: C.ink, backgroundColor: C.surface2, borderRadius: 14, paddingHorizontal: 14, minHeight: 48 },
});
