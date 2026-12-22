import { useCallback, useState } from "react";
import { RefreshControl } from "react-native";
import { useTheme } from "../theme/ThemeContext";
import useLatest from "./useLatest";

// Pull-to-refresh for a page's ScrollView / FlatList / SectionList:
//   const { refreshControl } = usePullRefresh(() => load({ silent: true }));
//   <ScrollView refreshControl={refreshControl}>
// `load` may return a promise; the spinner stays up until it settles. Loaders should skip their
// full-page loading state on a refresh, or the list unmounts mid-pull.
export default function usePullRefresh(load) {
  const { colors } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const loadRef = useLatest(load);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadRef.current?.();
    } catch {
      // loaders show their own error toasts
    } finally {
      setRefreshing(false);
    }
  }, [loadRef]);

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      colors={[colors.primary]}
      tintColor={colors.primary}
      progressBackgroundColor="#ffffff"
    />
  );

  return { refreshing, onRefresh, refreshControl };
}
