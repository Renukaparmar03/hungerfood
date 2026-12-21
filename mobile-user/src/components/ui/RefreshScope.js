// Pull-to-refresh for every page. Each route is wrapped in a RefreshScope (root Stack and Tabs
// screenLayout); a screen passes usePullToRefresh() as its scroll view's refreshControl. Pulling
// remounts that one route, so it re-runs its loaders like a browser reload of the web page.
import { createContext, Fragment, useCallback, useContext, useEffect, useRef, useState } from "react";
import { RefreshControl } from "react-native";
import { useTheme } from "../../theme/ThemeContext";

const RefreshContext = createContext(null);
const SPINNER_MS = 700;

export function RefreshScope({ children }) {
  const [generation, setGeneration] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setGeneration((g) => g + 1);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setRefreshing(false), SPINNER_MS);
  }, []);

  return (
    <RefreshContext.Provider value={{ refreshing, refresh }}>
      <Fragment key={generation}>{children}</Fragment>
    </RefreshContext.Provider>
  );
}

// A RefreshControl element for ScrollView/FlatList, or undefined outside a RefreshScope.
export function usePullToRefresh() {
  const ctx = useContext(RefreshContext);
  const { colors } = useTheme();
  if (!ctx) return undefined;
  return (
    <RefreshControl
      refreshing={ctx.refreshing}
      onRefresh={ctx.refresh}
      colors={[colors.primary]}
      tintColor={colors.primary}
      progressBackgroundColor={colors.card || "#ffffff"}
    />
  );
}
