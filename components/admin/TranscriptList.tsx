"use client";

import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  assignTranscript,
  deleteTranscript,
  getTranscripts,
  getTranscriptText,
  type TranscriptListRow,
} from "@/lib/actions/transcript/server.actions";

const MATCH_LABELS = {
  matched: "Matched",
  needs_review: "Needs review",
  unmatched: "Unmatched",
} as const;
const FILE_LABELS = {
  pending: "Waiting",
  processing: "Saving",
  completed: "Saved",
  failed: "Failed",
} as const;

export default function TranscriptList() {
  const [filter, setFilter] = useState("all");
  const [rows, setRows] = useState<TranscriptListRow[] | null>(null);
  const [text, setText] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await getTranscripts(filter === "unassigned"));
    } catch {
      setRows([]);
      toast.error("Unable to load transcripts");
    }
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (action: () => Promise<unknown>, failure: string) => {
    try {
      await action();
    } catch {
      toast.error(failure);
    }
    await load();
  };

  const view = async (id: string) => {
    try {
      setText(await getTranscriptText(id));
    } catch {
      toast.error("Unable to open the transcript");
    }
  };

  return (
    <div className="space-y-4">
      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="unassigned">To assign</TabsTrigger>
        </TabsList>
      </Tabs>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Recorded</TableHead>
            <TableHead>Session</TableHead>
            <TableHead>Match</TableHead>
            <TableHead>File</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {!rows?.length && (
            <TableRow>
              <TableCell colSpan={5} className="text-center text-muted-foreground">
                {rows ? "No transcripts." : "Loading…"}
              </TableCell>
            </TableRow>
          )}
          {rows?.map((row) => (
            <TableRow key={row.id}>
              <TableCell>
                {row.recordingStart ? new Date(row.recordingStart).toLocaleString() : "Unknown"}
              </TableCell>
              <TableCell>
                {row.matchStatus === "matched" ? (
                  (row.session?.label ?? "Unknown session")
                ) : (
                  <Select
                    onValueChange={(sessionId) =>
                      run(
                        () => assignTranscript(row.id, sessionId),
                        "Unable to assign the transcript",
                      )
                    }
                    disabled={!row.options.length}
                  >
                    <SelectTrigger aria-label="Assign to session" className="max-w-md">
                      <SelectValue
                        placeholder={row.options.length ? "Assign a session" : "No nearby sessions"}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {row.options.map((session) => (
                        <SelectItem key={session.id} value={session.id}>
                          {session.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </TableCell>
              <TableCell>
                <Badge variant={row.matchStatus === "matched" ? "secondary" : "outline"}>
                  {MATCH_LABELS[row.matchStatus]}
                </Badge>
              </TableCell>
              <TableCell>
                <Badge
                  variant={row.processingStatus === "failed" ? "destructive" : "secondary"}
                  title={row.lastError ?? undefined}
                >
                  {FILE_LABELS[row.processingStatus]}
                </Badge>
              </TableCell>
              <TableCell className="space-x-2 text-right whitespace-nowrap">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={row.processingStatus !== "completed"}
                  onClick={() => view(row.id)}
                >
                  View
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="sm" variant="ghost">
                      Delete
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete this transcript?</AlertDialogTitle>
                      <AlertDialogDescription>
                        The stored file is removed and can&apos;t be recovered here.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() =>
                          run(() => deleteTranscript(row.id), "Unable to delete the transcript")
                        }
                      >
                        Delete
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog open={text !== null} onOpenChange={(open) => !open && setText(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Transcript</DialogTitle>
          </DialogHeader>
          <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap text-sm">{text}</pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}
