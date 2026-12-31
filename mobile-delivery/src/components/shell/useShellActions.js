// DeliveryHomeV2's handlers that it passes to OrdersV2 (onAccept, onPass, onOpen),
// shared by the Orders tab and the feed overlays.
import { router } from "expo-router";
import { useCallback, useMemo } from "react";
import { useDelivery } from "../../context/DeliveryContext";

export default function useShellActions() {
  const { acceptOffer, passOffer, openAcceptedOrder } = useDelivery();

  // handleAcceptOffer: accept (ghost-assign lock, removal and /orders/active refresh live in the context).
  // Rejects on failure so an ActionSlider can reset.
  const acceptOrder = useCallback((order) => acceptOffer(order), [acceptOffer]);

  // handlePassOffer
  const passOrder = useCallback((order) => passOffer(order), [passOffer]);

  // handleOpenAcceptedOrder: select the order, derive its phase and show the feed.
  const openOrder = useCallback(
    (order) => {
      openAcceptedOrder(order);
      router.navigate("/");
    },
    [openAcceptedOrder],
  );

  return useMemo(
    () => ({ acceptOrder, passOrder, openOrder }),
    [acceptOrder, openOrder, passOrder],
  );
}
