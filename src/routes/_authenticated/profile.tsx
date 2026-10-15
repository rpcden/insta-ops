import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { LogOut, Download, Plus } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ROLES, ROLE_LABEL, useMe, usePeople, type Role } from "@/lib/ops";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "Profile & settings — InstaOps Manager" },
      { name: "description", content: "Your profile, app install and admin management of employees and teams." },
      { property: "og:title", content: "Profile — InstaOps Manager" },
      { property: "og:description", content: "Your profile, app install and admin management of employees and teams." },
    ],
  }),
  component: ProfilePage,
});

type BIP = Event & { prompt: () => Promise<void> };
const NONE = "__none";

function ProfilePage() {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [install, setInstall] = useState<BIP | null>(null);

  useEffect(() => { if (me.data?.profile) setName(me.data.profile.full_name); }, [me.data?.profile]);
  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setInstall(e as BIP); };
    window.addEventListener("beforeinstallprompt", h);
    return () => window.removeEventListener("beforeinstallprompt", h);
  }, []);

  async function saveName() {
    const { error } = await supabase.from("profiles").update({ full_name: name.trim().slice(0, 100) }).eq("id", me.data!.id);
    if (error) return toast.error(error.message);
    toast.success("Profile updated");
    qc.invalidateQueries({ queryKey: ["me"] });
    qc.invalidateQueries({ queryKey: ["people"] });
  }
  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div>
      <header className="hero-glow px-4 pt-6 pb-4">
        <h1 className="text-2xl font-semibold">Profile</h1>
        <p className="text-xs text-muted-foreground">{me.data?.email}</p>
        <div className="mt-2 flex flex-wrap gap-1">
          {me.data?.roles.map((r) => <span key={r} className="chip-info rounded-full px-2 py-0.5 text-[11px] font-semibold">{ROLE_LABEL[r]}</span>)}
        </div>
      </header>
      <div className="space-y-4 px-4">
        <section className="card-surface space-y-2 p-4">
          <h2 className="text-sm font-semibold text-muted-foreground">Display name</h2>
          <div className="flex gap-2">
            <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} className="h-11 rounded-xl" />
            <Button className="h-11 rounded-xl" onClick={saveName}>Save</Button>
          </div>
        </section>

        <section className="card-surface space-y-2 p-4">
          <h2 className="text-sm font-semibold text-muted-foreground">Install app</h2>
          {install ? (
            <Button className="w-full rounded-xl" onClick={() => install.prompt()}><Download className="h-4 w-4" /> Add to home screen</Button>
          ) : (
            <p className="text-sm text-muted-foreground">On Android Chrome: menu ⋮ → "Add to Home screen". On iPhone Safari: Share → "Add to Home Screen".</p>
          )}
        </section>

        {me.data?.isAdmin && <AdminPanel selfId={me.data.id} />}

        <Button variant="secondary" className="h-12 w-full rounded-xl" onClick={signOut}><LogOut className="h-4 w-4" /> Sign out</Button>
      </div>
    </div>
  );
}

function AdminPanel({ selfId }: { selfId: string }) {
  const people = usePeople();
  const qc = useQueryClient();
  const [teamName, setTeamName] = useState("");
  const refresh = () => { qc.invalidateQueries({ queryKey: ["people"] }); qc.invalidateQueries({ queryKey: ["me"] }); };

  async function toggleRole(uid: string, role: Role, has: boolean) {
    const { error } = has
      ? await supabase.from("user_roles").delete().eq("user_id", uid).eq("role", role)
      : await supabase.from("user_roles").insert({ user_id: uid, role });
    if (error) return toast.error(error.message);
    refresh();
  }
  async function setTeam(uid: string, team: string) {
    const { error } = await supabase.from("profiles").update({ team_id: team === NONE ? null : team }).eq("id", uid);
    if (error) return toast.error(error.message);
    refresh();
  }
  async function addTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!teamName.trim()) return;
    const { error } = await supabase.from("teams").insert({ name: teamName.trim().slice(0, 80) });
    if (error) return toast.error(error.message);
    setTeamName(""); refresh();
  }
  async function setLeader(teamId: string, leader: string) {
    const { error } = await supabase.from("teams").update({ leader_id: leader === NONE ? null : leader }).eq("id", teamId);
    if (error) return toast.error(error.message);
    refresh();
  }

  const d = people.data;
  return (
    <>
      <section className="card-surface space-y-3 p-4">
        <h2 className="text-sm font-semibold text-muted-foreground">Teams</h2>
        {d?.teams.map((t) => (
          <div key={t.id} className="flex items-center gap-2">
            <span className="w-28 shrink-0 truncate text-sm font-medium">{t.name}</span>
            <Select value={t.leader_id ?? NONE} onValueChange={(v) => setLeader(t.id, v)}>
              <SelectTrigger className="h-10 flex-1 rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No leader</SelectItem>
                {d.profiles.map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name || p.email}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        ))}
        <form onSubmit={addTeam} className="flex gap-2">
          <Input placeholder="New team name" value={teamName} onChange={(e) => setTeamName(e.target.value)} className="h-10 rounded-xl" />
          <Button size="icon" className="h-10 w-10 rounded-xl" aria-label="Add team"><Plus /></Button>
        </form>
      </section>

      <section className="card-surface space-y-4 p-4">
        <h2 className="text-sm font-semibold text-muted-foreground">Employees & roles</h2>
        {d?.profiles.map((p) => {
          const roles = d.rolesOf(p.id);
          return (
            <div key={p.id} className="space-y-2 border-b pb-4 last:border-0 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{p.full_name || "—"}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{p.email}</p>
                </div>
                <Select value={p.team_id ?? NONE} onValueChange={(v) => setTeam(p.id, v)}>
                  <SelectTrigger className="h-9 w-32 rounded-xl text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>No team</SelectItem>
                    {d.teams.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-wrap gap-1">
                {ROLES.map((r) => {
                  const has = roles.includes(r);
                  const locked = r === "admin" && p.id === selfId;
                  return (
                    <button key={r} disabled={locked} onClick={() => toggleRole(p.id, r, has)}
                      className={cn("rounded-full border px-2.5 py-1 text-[11px] font-medium disabled:opacity-50", has ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground")}>
                      {ROLE_LABEL[r]}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        <p className="text-[11px] text-muted-foreground">New employees appear here after they create an account. Assign them to accounts from each account's page.</p>
      </section>
    </>
  );
}
