"use client";

import { useState } from "react";
import type { Profile } from "@/types";
import { banProfileLogin } from "@/lib/actions/profile/server.actions";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const MIN_REASON = 10;
const MAX_REASON = 1000;

/**
 * #968: ban a terminated tutor or student instead of deleting them. Nothing is
 * deleted; see ban_profile_login (20261208000000_ban_terminated_logins.sql).
 */
export default function BanProfileForm({
  profiles,
  roleLabel,
  bannedUserIds,
  onBanned,
}: {
  profiles: Profile[];
  roleLabel: "Tutor" | "Student";
  bannedUserIds: Set<string>;
  onBanned: (profile: Profile) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const candidates = profiles.filter(
    (p) => p.role === roleLabel && p.userId && !bannedUserIds.has(p.userId),
  );
  const selected = candidates.find((p) => p.id === selectedId);
  const reasonLength = reason.trim().length;
  const canBan = Boolean(selected) && reasonLength >= MIN_REASON && reasonLength <= MAX_REASON;
  const idPrefix = `ban-${roleLabel.toLowerCase()}`;

  const handleOpenChange = (next: boolean) => {
    if (submitting) return;
    setOpen(next);
    setSelectedId("");
    setReason("");
    setError("");
  };

  const handleBan = async () => {
    if (!selected || !canBan || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await banProfileLogin(selected.id, reason);
      if (!result.success) {
        setError(result.message);
        return;
      }
      setOpen(false);
      setSelectedId("");
      setReason("");
      onBanned(selected);
    } catch {
      setError(`Unable to ban this ${roleLabel.toLowerCase()}. Refresh the page and try again.`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" className="text-destructive">
          Ban {roleLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Ban a {roleLabel.toLowerCase()} from signing in</DialogTitle>
          <DialogDescription>
            For someone who was terminated. Nothing is deleted: their sessions, enrollments and
            hours stay on record.
          </DialogDescription>
        </DialogHeader>
        <div
          className="rounded-md border border-destructive bg-destructive/5 p-4 space-y-2 text-sm"
          role="note"
        >
          <p>
            Banning marks them Inactive, the same as Deactivate: their enrollments are paused, they
            leave the pairing queue and pending matches go to someone else.
          </p>
          <p>
            It also signs them out everywhere and stops their email from signing in with a password
            or an emailed code.
          </p>
          <p>
            If another active profile uses the same email (for example siblings on a parent&apos;s
            email), deactivate that profile first or use Deactivate instead. Reactivating them later
            lifts the ban.
          </p>
        </div>
        <fieldset disabled={submitting} className="grid gap-4 min-w-0">
          <legend className="sr-only">Ban confirmation</legend>
          <div className="space-y-2">
            <p id={`${idPrefix}-selector-label`} className="text-sm font-medium">
              Search by name or email
            </p>
            <div aria-labelledby={`${idPrefix}-selector-label`}>
              <Combobox
                // Remount on open so a previous selection doesn't linger in the input.
                key={String(open)}
                list={candidates.map((p) => ({
                  value: p.id,
                  label: `${p.firstName} ${p.lastName} - ${p.email}`,
                }))}
                category={`${roleLabel.toLowerCase()}s to ban`}
                onValueChange={(id) => {
                  setSelectedId(id);
                  setError("");
                }}
              />
            </div>
            {selected && (
              <p className="text-sm break-words">
                Selected:{" "}
                <strong>
                  {selected.firstName} {selected.lastName} ({selected.email})
                </strong>
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-reason`}>Reason</Label>
            <Textarea
              id={`${idPrefix}-reason`}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              minLength={MIN_REASON}
              maxLength={MAX_REASON}
              placeholder="Why they were terminated, for the record."
            />
            <p className="text-xs text-muted-foreground">
              At least {MIN_REASON} characters. Only admins can see it.
            </p>
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={submitting} onClick={() => handleOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={!canBan || submitting} onClick={handleBan}>
            {submitting ? `Banning ${roleLabel}…` : `Ban ${roleLabel}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
