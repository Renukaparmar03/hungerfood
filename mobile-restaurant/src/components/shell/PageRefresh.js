// Pull to refresh for every protected screen (native-only; the web reloads the page instead).
// withPageRefresh(Screen) wraps a screen in a boundary; the screen passes
// refreshControl={<PageRefreshControl />} to its main ScrollView / FlatList. Pulling remounts the
// screen, so it loads everything again exactly as on first open (and drops unsaved form input,
// like a browser reload). Screens with their own reload (Take Away, Hub outlets) keep theirs.
import { createContext, Fragment, useCallback, useContext, useEffect, useRef, useState } from "react";
import { RefreshControl } from "react-native";
import { brand } from "../../theme/tokens";

const PageRefreshContext = createContext(null);

// Long enough for the spinner to read as a refresh; the remounted screen shows its own loaders.
const SPINNER_MS = 700;

export function PageRefreshBoundary({ children }) {
  const [key, setKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setKey((k) => k + 1);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setRefreshing(false), SPINNER_MS);
  }, []);

  return (
    <PageRefreshContext.Provider value={{ refreshing, refresh }}>
      <Fragment key={key}>{children}</Fragment>
    </PageRefreshContext.Provider>
  );
}

export function withPageRefresh(Component) {
  function PageRefreshScreen(props) {
    return (
      <PageRefreshBoundary>
        <Component {...props} />
      </PageRefreshBoundary>
    );
  }
  PageRefreshScreen.displayName = `PageRefresh(${Component.displayName || Component.name || "Screen"})`;
  return PageRefreshScreen;
}

// Pass as refreshControl={<PageRefreshControl />} to the screen's main ScrollView / FlatList. A
// component, not a hook, so lists rendered conditionally stay within the rules of hooks. The
// scroll view clones it with its own props (style, and on Android the scroll view as child).
export function PageRefreshControl(props) {
  const ctx = useContext(PageRefreshContext);
  return (
    <RefreshControl
      {...props}
      enabled={Boolean(ctx)}
      refreshing={ctx?.refreshing ?? false}
      onRefresh={ctx?.refresh}
      colors={[brand.primary]}
      tintColor={brand.primary}
    />
  );
}
