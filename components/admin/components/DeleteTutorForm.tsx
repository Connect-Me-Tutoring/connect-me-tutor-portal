"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Profile } from "@/types";
import { deleteUser } from "@/lib/actions/auth/server.actions";
import { tutorDeletionConfirmationSchema } from "@/lib/auth/tutor-deletion";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export default function DeleteTutorForm({
  tutors,
  onDeleted,
}: {
  tutors: Profile[];
  onDeleted: (profileId: string, email: string) => void;
}) {
  const t = useTranslations("adminPeople.forms.deleteTutor");
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [recoveryAttempted, setRecoveryAttempted] = useState(false);
  const [firstAccessFailure, setFirstAccessFailure] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const selected = tutors.find((tutor) => tutor.id === selectedId);
  const confirmation = tutorDeletionConfirmationSchema.safeParse({
    email,
    reason,
    recoveryAttempted,
    firstAccessFailure,
  });
  const canDelete = Boolean(
    selected?.email &&
    email.trim().toLowerCase() === selected.email.trim().toLowerCase() &&
    confirmation.success,
  );

  const resetConfirmation = () => {
    setEmail("");
    setReason("");
    setRecoveryAttempted(false);
    setFirstAccessFailure(false);
    setError("");
  };
  const handleOpenChange = (next: boolean) => {
    if (submitting) return;
    setOpen(next);
    setSelectedId("");
    resetConfirmation();
  };
  const handleDelete = async () => {
    if (!selected || !canDelete || !confirmation.success || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await deleteUser(selected.id, confirmation.data);
      if (!result.success) {
        setError(result.message);
        return;
      }
      setOpen(false);
      setSelectedId("");
      resetConfirmation();
      onDeleted(selected.id, result.email);
    } catch {
      setError(t("errors.deletionFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" className="text-destructive">
          {t("trigger")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("dialogTitle")}</DialogTitle>
          <DialogDescription>{t("dialogDescription")}</DialogDescription>
        </DialogHeader>
        <div
          className="rounded-md border border-destructive bg-destructive/5 p-4 space-y-3 text-sm"
          role="note"
        >
          <p className="font-bold text-destructive">{t("warning.recommendDeactivate")}</p>
          <p>{t("warning.lastResort")}</p>
          <p>{t("warning.permanent")}</p>
          <p>{t("warning.existingActivity")}</p>
        </div>
        <fieldset disabled={submitting} className="grid gap-4 min-w-0">
          <legend className="sr-only">{t("confirmationLegend")}</legend>
          <div className="space-y-2">
            <p id="delete-tutor-selector-label" className="text-sm font-medium">
              {t("searchLabel")}
            </p>
            <div aria-labelledby="delete-tutor-selector-label">
              <Combobox
                key={String(open)}
                list={tutors
                  .filter((tutor) => tutor.role === "Tutor")
                  .map((tutor) => ({
                    value: tutor.id,
                    label: `${tutor.firstName} ${tutor.lastName} — ${tutor.email}`,
                  }))}
                category={t("comboboxCategory")}
                onValueChange={(id) => {
                  setSelectedId(id);
                  resetConfirmation();
                }}
              />
            </div>
            {selected && (
              <p className="text-sm break-words">
                {t("selected")}{" "}
                <strong>
                  {selected.firstName} {selected.lastName} ({selected.email})
                </strong>
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="delete-tutor-reason">{t("reasonLabel")}</Label>
            <Textarea
              id="delete-tutor-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              minLength={20}
              maxLength={2000}
              placeholder={t("reasonPlaceholder")}
            />
            <p className="text-xs text-muted-foreground">{t("reasonHint")}</p>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id="delete-tutor-first-access"
              checked={firstAccessFailure}
              onCheckedChange={(checked) => setFirstAccessFailure(checked === true)}
              className="mt-0.5"
            />
            <Label htmlFor="delete-tutor-first-access" className="text-sm font-normal leading-snug">
              {t("firstAccessCheckbox")}
            </Label>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id="delete-tutor-recovery"
              checked={recoveryAttempted}
              onCheckedChange={(checked) => setRecoveryAttempted(checked === true)}
              className="mt-0.5"
            />
            <Label htmlFor="delete-tutor-recovery" className="text-sm font-normal leading-snug">
              {t("recoveryCheckbox")}
            </Label>
          </div>
          <div className="space-y-2">
            <Label htmlFor="delete-tutor-email">{t("emailConfirmLabel")}</Label>
            <Input
              id="delete-tutor-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={submitting} onClick={() => handleOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button variant="destructive" disabled={!canDelete || submitting} onClick={handleDelete}>
            {submitting ? t("deleting") : t("confirm")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
