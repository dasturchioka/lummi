/** The `modal` slot: an order opened from the board or the list lies over it as a popup. */
export default function OrdersLayout({
  children,
  modal,
}: {
  children: React.ReactNode;
  modal: React.ReactNode;
}) {
  return (
    <>
      {children}
      {modal}
    </>
  );
}
