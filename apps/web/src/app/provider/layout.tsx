/** Dispatch dashboard for provider owners and dispatch staff. Split into its own app only if it diverges. */
export default function ProviderLayout({ children }: LayoutProps<'/provider'>) {
  return (
    <div className="flex min-h-full flex-1">
      <aside className="w-56 border-r border-neutral-100 bg-neutral-0 p-4 font-semibold text-brand-primary">Sernus Dispatch</aside>
      <main className="flex-1 p-8">{children}</main>
    </div>
  );
}
