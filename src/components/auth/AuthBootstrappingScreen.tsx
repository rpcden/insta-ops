/** Shown while Supabase restores session from storage (avoids login flicker on cold start). */
export function AuthBootstrappingScreen() {
  return (
    <div className="hero-glow flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <img src="/icon-192.png" alt="" width={72} height={72} className="rounded-2xl" />
      <p className="mt-4 text-sm text-muted-foreground">Restoring session…</p>
    </div>
  );
}
