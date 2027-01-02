import TranscriptList from "@/components/admin/TranscriptList";

export default function TranscriptsPage() {
  return (
    <main className="p-8">
      <h1 className="text-3xl font-bold mb-6 text-connect-me-blue-5">Session transcripts</h1>
      <TranscriptList />
    </main>
  );
}
