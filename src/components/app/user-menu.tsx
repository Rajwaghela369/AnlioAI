'use client';

import { toast } from 'sonner';
import { LogOut } from 'lucide-react';
import { authClient } from '@/lib/auth/client';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

function initials(name: string | null | undefined, email: string) {
  return (
    name
      ?.trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join('') ||
    email[0] ||
    'A'
  )
    .slice(0, 2)
    .toUpperCase();
}

export function UserMenu() {
  const session = authClient.useSession();
  const user = session.data?.user;
  if (session.isPending || !user)
    return <div className="size-8 animate-pulse rounded-full bg-muted" aria-hidden />;
  async function signOut() {
    try {
      const response = await authClient.signOut();
      if (response.error) {
        toast.error('Could not sign out. Try again.');
        return;
      }
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full load so the server sees the new session cookie
      window.location.assign('/');
    } catch {
      toast.error('Could not sign out. Try again.');
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label="Open user menu">
        <Avatar>
          <AvatarFallback>{initials(user.name, user.email)}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="truncate font-normal">{user.email}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={signOut}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
