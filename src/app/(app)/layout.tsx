import { UserMenu } from '@/components/app/user-menu';

export default function AppLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex h-16 items-center justify-between border-b px-6">
        <span className="font-semibold tracking-tight">Anlio AI</span>
        <UserMenu />
      </header>
      <main className="flex flex-1 flex-col">{children}</main>
    </div>
  );
}
