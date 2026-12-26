"use client";

import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import toast from "react-hot-toast";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createClient } from "@/lib/supabase/client";
import {
  importDataset,
  listDatasets,
  previewDataset,
} from "@/lib/actions/data-portal/uploads.actions";
import {
  MAX_UPLOAD_BYTES,
  UPLOADS_BUCKET,
  datasetNameFromFilename,
  datasetNameSchema,
  datasetTitleFromFilename,
  parseCsvForImport,
  storagePathFor,
  type DatasetPreview,
  type DatasetSummary,
} from "@/lib/data-portal/uploads";

/**
 * Uploaded data: CSVs an admin adds, kept as shared tables for every admin.
 *
 * The file goes straight to the private bucket from here, and the server
 * then builds the table from that stored copy. Uploading under a name that
 * already exists replaces that table; the earlier file stays in the bucket.
 */

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; datasets: DatasetSummary[] };

type UploadForm = { file: File | null; name: string; title: string };

const EMPTY_FORM: UploadForm = { file: null, name: "", title: "" };

function fileId(): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `${stamp}-${crypto.randomUUID().slice(0, 8)}`;
}

export function DataPortalUploads() {
  const [list, setList] = useState<ListState>({ status: "loading" });
  const form = useForm<UploadForm>({ defaultValues: EMPTY_FORM });
  const file = useWatch({ control: form.control, name: "file" });
  const name = useWatch({ control: form.control, name: "name" });
  const pending = form.formState.isSubmitting;
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<DatasetPreview | null>(null);
  const [previewing, setPreviewing] = useState<string | null>(null);
  // A file input can only be cleared by remounting it.
  const [fileInputKey, setFileInputKey] = useState(0);
  const started = useRef(false);

  const refresh = async () => {
    let outcome: Awaited<ReturnType<typeof listDatasets>>;
    try {
      outcome = await listDatasets();
    } catch {
      outcome = { ok: false, error: "Uploaded data could not be loaded." };
    }
    setList(
      outcome.ok
        ? { status: "ready", datasets: outcome.datasets }
        : { status: "error", message: outcome.error },
    );
  };

  useEffect(() => {
    // Strict mode mounts effects twice in development; load once.
    if (started.current) return;
    started.current = true;
    void refresh();
  }, []);

  const existing =
    list.status === "ready" ? list.datasets.find((dataset) => dataset.name === name) : undefined;

  const choose = (chosen: File | null) => {
    setError(null);
    form.reset(
      chosen
        ? {
            file: chosen,
            name: datasetNameFromFilename(chosen.name),
            title: datasetTitleFromFilename(chosen.name),
          }
        : EMPTY_FORM,
    );
  };

  const upload = async ({ file, name, title }: UploadForm) => {
    if (!file) return;
    setError(null);

    try {
      // Checked here first so a file that cannot be imported is never kept.
      // The server checks the stored copy again.
      const parsed = parseCsvForImport(await file.text());
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }

      const storagePath = storagePathFor(name, fileId());
      const { error: storageError } = await createClient()
        .storage.from(UPLOADS_BUCKET)
        .upload(storagePath, file, { contentType: "text/csv", upsert: false });
      if (storageError) {
        setError("The file could not be uploaded. Try again in a moment.");
        return;
      }

      const outcome = await importDataset({
        name,
        title: title.trim(),
        storagePath,
        filename: file.name,
      });
      if (!outcome.ok) {
        setError(outcome.error);
        return;
      }

      toast.success(
        `${outcome.dataset.title}: ${outcome.dataset.rowCount.toLocaleString()} rows and ${outcome.dataset.columns.length} columns saved as uploads.${outcome.dataset.name}.`,
      );
      form.reset(EMPTY_FORM);
      setFileInputKey((key) => key + 1);
      setPreview(null);
      await refresh();
    } catch {
      setError("The upload could not be saved. Try again in a moment.");
    }
  };

  const togglePreview = async (datasetName: string) => {
    if (preview?.name === datasetName) {
      setPreview(null);
      return;
    }
    setError(null);
    setPreviewing(datasetName);
    try {
      const outcome = await previewDataset(datasetName);
      if (outcome.ok) setPreview(outcome.preview);
      else setError(outcome.error);
    } catch {
      setError("This dataset could not be loaded.");
    } finally {
      setPreviewing(null);
    }
  };

  return (
    <Card role="region" aria-labelledby="dp-uploads-heading">
      <CardHeader>
        <CardTitle id="dp-uploads-heading" className="text-lg">
          Uploaded data
        </CardTitle>
        <CardDescription>
          Shared with every admin. Tutors and students can&apos;t see it.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(upload)} className="space-y-4">
            <div className="grid items-start gap-4 md:grid-cols-3">
              <FormField
                control={form.control}
                name="file"
                rules={{
                  validate: (chosen) => {
                    if (!chosen) return "Choose a .csv file.";
                    if (!chosen.name.toLowerCase().endsWith(".csv")) return "Choose a .csv file.";
                    return chosen.size <= MAX_UPLOAD_BYTES || "The file is larger than 25 MB.";
                  },
                }}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>CSV file</FormLabel>
                    <FormControl>
                      <Input
                        key={fileInputKey}
                        type="file"
                        accept=".csv,text/csv"
                        name={field.name}
                        ref={field.ref}
                        disabled={pending}
                        onBlur={field.onBlur}
                        onChange={(event) => choose(event.target.files?.[0] ?? null)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {file && (
                <>
                  <FormField
                    control={form.control}
                    name="name"
                    rules={{
                      validate: (value) =>
                        datasetNameSchema.safeParse(value).success ||
                        "Use lowercase letters, numbers and underscores, starting with a letter.",
                    }}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Table name</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            maxLength={48}
                            disabled={pending}
                            onChange={(event) => field.onChange(event.target.value.toLowerCase())}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="title"
                    rules={{
                      validate: (value) => value.trim() !== "" || "Give the dataset a title.",
                    }}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Title</FormLabel>
                        <FormControl>
                          <Input {...field} maxLength={120} disabled={pending} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </>
              )}
            </div>

            {file && existing && !pending && (
              <p className="text-sm text-muted-foreground">
                This replaces {existing.title} ({existing.rowCount.toLocaleString()} rows). The
                earlier file is kept.
              </p>
            )}

            {file && (
              <Button
                type="submit"
                className="gap-2 bg-connect-me-blue-3 hover:bg-connect-me-blue-4"
                disabled={pending}
              >
                {pending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                {existing ? "Replace" : "Upload"}
              </Button>
            )}
          </form>
        </Form>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        {list.status === "loading" ? (
          <div className="space-y-2" aria-busy="true">
            <span className="sr-only">Loading uploaded data</span>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : list.status === "error" ? (
          <p role="alert" className="text-sm text-destructive">
            {list.message}
          </p>
        ) : list.datasets.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No data has been uploaded yet.
          </p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Dataset</TableHead>
                  <TableHead scope="col">Table</TableHead>
                  <TableHead scope="col">Rows</TableHead>
                  <TableHead scope="col">Columns</TableHead>
                  <TableHead scope="col">Uploaded</TableHead>
                  <TableHead scope="col">
                    <span className="sr-only">Preview</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.datasets.map((dataset) => (
                  <TableRow key={dataset.name}>
                    <TableCell>
                      <p className="font-medium">{dataset.title}</p>
                      <p className="text-xs text-muted-foreground">{dataset.originalFilename}</p>
                    </TableCell>
                    <TableCell className="text-muted-foreground">uploads.{dataset.name}</TableCell>
                    <TableCell className="tabular-nums">
                      {dataset.rowCount.toLocaleString()}
                    </TableCell>
                    <TableCell className="tabular-nums">{dataset.columns.length}</TableCell>
                    <TableCell>
                      {new Date(dataset.uploadedAt).toLocaleDateString()}
                      {dataset.uploadedBy ? ` · ${dataset.uploadedBy}` : ""}
                      {dataset.versions > 1 ? ` · ${dataset.versions} versions` : ""}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={previewing !== null}
                        onClick={() => void togglePreview(dataset.name)}
                      >
                        {previewing === dataset.name ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : preview?.name === dataset.name ? (
                          "Hide"
                        ) : (
                          "Preview"
                        )}
                        <span className="sr-only"> {dataset.title}</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {preview && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              First {preview.rows.length} of {preview.rowCount.toLocaleString()} rows of uploads.
              {preview.name}
            </p>
            <div className="max-h-96 overflow-y-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    {preview.columns.map((column) => (
                      <TableHead key={column} scope="col" className="whitespace-nowrap">
                        {column}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.rows.map((row, index) => (
                    <TableRow key={index}>
                      {row.map((value, cell) => (
                        <TableCell key={cell} className="whitespace-nowrap py-2">
                          {value ?? "—"}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
