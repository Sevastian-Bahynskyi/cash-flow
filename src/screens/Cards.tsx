import { ScrollView, useWindowDimensions, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useLocalSearchParams } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useStore } from '@/core/data/store';
import { PARTNER } from '@/core/partner';
import type { PaymentCardRow } from '@/core/data/types';
import { C } from '@/ui/kit/theme';
import { Empty, Header, T } from '@/ui/kit/ui';
import { Gate } from '@/ui/kit/money';
import { FormErr, useSaver } from '@/ui/kit/forms';
import { PayCard, type Owner } from '@/ui/aura/PayCard';

const MOVE = LinearTransition.springify().duration(500).dampingRatio(0.85);

function CardsBody() {
  const { tables, userId } = useStore();
  const { err, save } = useSaver();
  const { width } = useWindowDimensions();
  // QA only: ?flip=4857 opens that card on its back for a screenshot
  const { flip } = useLocalSearchParams<{ flip?: string }>();
  // cards nobody has claimed come first, then the most used
  const cards = [...(tables?.payment_cards ?? [])].sort((a, b) => Number(a.owner !== null) - Number(b.owner !== null) || b.seen_count - a.seen_count);
  const open = cards.filter((c) => !c.owner).length;
  const onSave = (c: PaymentCardRow) => (owner: Owner, label: string | null): Promise<boolean> => {
    const msg = owner !== c.owner ? `*${c.suffix} is ${owner === 'me' ? 'yours' : `${PARTNER}’s`} now` : 'Saved';
    return save(msg, [[['payment_cards', 'transactions'], () => supabase.from('payment_cards').update({ owner, label }).eq('user_id', userId ?? '').eq('suffix', c.suffix)]]);
  };
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 140 }} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        <Header back title="Cards" sub="Tell the app whose each card is" />
        <View style={{ paddingHorizontal: 16, gap: 18 }}>
          {open ? <T k="note">{open === 1 ? 'One card has no owner yet.' : `${open} cards have no owner yet.`} Tap a card to say whose it is.</T> : null}
          {cards.length ? cards.map((c, i) => (
            <Animated.View key={c.suffix} layout={MOVE}>
              <PayCard card={c} index={i} w={width - 32} onSave={onSave(c)} startFlipped={flip === c.suffix} />
            </Animated.View>
          )) : <Empty title="No cards yet." sub="They show up after your bank syncs." />}
          <FormErr err={err} />
          {cards.length ? <T k="note">Top-ups into the joint account count for whoever owns the card.</T> : null}
        </View>
      </ScrollView>
    </View>
  );
}

export default function CardsScreen() { return <Gate>{() => <CardsBody />}</Gate>; }
