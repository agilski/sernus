/** Platform admin: onboard providers, manage categories, support, audit trail. */
export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return (
    <div className="flex min-h-full flex-1">
      <aside className="w-56 border-r border-neutral-100 bg-neutral-0 p-4 font-semibold text-neutral-900">Sernus Admin</aside>
      <main className="flex-1 p-8">{children}</main>
    </div>
  );
}
