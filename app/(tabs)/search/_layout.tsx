import { useState } from 'react';
import { Platform } from 'react-native';
import { Slot, Stack } from 'expo-router';
import { SearchQuery } from '@/screens/Search';
import { C } from '@/ui/kit/theme';

export default function SearchLayout(): React.JSX.Element {
  const [query, setQuery] = useState('');
  if (Platform.OS !== 'ios' || parseInt(Platform.Version, 10) < 26) return <Slot />;
  return (
    <SearchQuery.Provider value={query}>
      <Stack screenOptions={{
        headerTransparent: true,
        title: '',
        headerSearchBarOptions: {
          placeholder: 'Search Cashflow',
          autoCapitalize: 'none',
          obscureBackground: false,
          hideWhenScrolling: false,
          tintColor: C.ink,
          onChangeText: (event) => setQuery(event.nativeEvent.text),
          onCancelButtonPress: () => setQuery(''),
        },
      }} />
    </SearchQuery.Provider>
  );
}
