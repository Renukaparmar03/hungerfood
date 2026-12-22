// Wrapper that lets the user drag a floating button anywhere on screen. A tap still reaches the
// child (the pan only takes over after the finger moves a few px). The button is kept inside the
// safe area, and the position is remembered per `storageKey` for the rest of the app session.
import { useEffect, useState } from "react";
import { Animated, PanResponder, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const MARGIN = 8;
const saved = new Map();

// Drag state lives in a plain mutable object (not React state) so the pan handlers, created once,
// always see the latest slot position and screen bounds.
function createDrag(storageKey) {
  const start = saved.get(storageKey) || { x: 0, y: 0 };
  const d = {
    pos: start,
    pan: new Animated.ValueXY(start),
    slot: null,
    bounds: { W: 0, H: 0, top: 0, bottom: 0 },
    view: null,
  };

  const clamp = (x, y) => {
    const l = d.slot;
    if (!l || !d.bounds.W) return { x, y };
    const { W, H, top, bottom } = d.bounds;
    const minX = -l.x + MARGIN;
    const maxX = W - (l.x + l.width) - MARGIN;
    const minY = -l.y + top + MARGIN;
    const maxY = H - (l.y + l.height) - bottom - MARGIN;
    return { x: Math.min(maxX, Math.max(minX, x)), y: Math.min(maxY, Math.max(minY, y)) };
  };

  // Window position of the untransformed slot (works inside any absolutely placed parent).
  d.measure = () =>
    d.view?.measureInWindow((x, y, width, height) => {
      d.slot = { x: x - d.pos.x, y: y - d.pos.y, width, height };
      const next = clamp(d.pos.x, d.pos.y);
      if (next.x !== d.pos.x || next.y !== d.pos.y) {
        d.pos = next;
        d.pan.setValue(next);
      }
    });

  d.setBounds = (b) => {
    d.bounds = b;
  };
  d.setView = (node) => {
    d.view = node;
  };

  const settle = () => Animated.spring(d.pan, { toValue: d.pos, friction: 7, useNativeDriver: false }).start();

  d.responder = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6,
    onPanResponderTerminationRequest: () => false,
    // the slot can move (cart bar shown/hidden), so re-read it whenever a drag starts
    onPanResponderGrant: () => d.measure(),
    onPanResponderMove: (_, g) => d.pan.setValue(clamp(d.pos.x + g.dx, d.pos.y + g.dy)),
    onPanResponderRelease: (_, g) => {
      d.pos = clamp(d.pos.x + g.dx, d.pos.y + g.dy);
      saved.set(storageKey, d.pos);
      settle();
    },
    onPanResponderTerminate: settle,
  });
  return d;
}

export default function Draggable({ storageKey, style, children, ...rest }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [{ pan, responder, measure, setView, setBounds }] = useState(() => createDrag(storageKey));

  useEffect(() => {
    setBounds({ W: width, H: height, top: insets.top, bottom: insets.bottom });
  }, [setBounds, width, height, insets.top, insets.bottom]);

  return (
    <Animated.View
      {...rest}
      {...responder.panHandlers}
      ref={setView}
      onLayout={measure}
      style={[style, { transform: pan.getTranslateTransform() }]}
    >
      {children}
    </Animated.View>
  );
}
