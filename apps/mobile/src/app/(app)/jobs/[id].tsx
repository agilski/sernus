import { useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

/** Job detail: status updates (On the way → On progress → Finished), chat, photos. */
export default function JobDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <View style={{ flex: 1, padding: 16 }}>
      <Text style={{ fontFamily: 'Figtree_600SemiBold' }}>Job {id}</Text>
    </View>
  );
}
