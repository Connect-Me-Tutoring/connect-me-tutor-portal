import TicketList from "@/components/admin/TicketList";
import SpotCheckTab from "@/components/admin/SpotCheckTab";
import { getTickets } from "@/lib/actions/ticket/server.actions";
import { Suspense } from "react";
import SkeletonTable from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

async function TicketsData() {
  const tickets = await getTickets();
  return <TicketList initialTickets={tickets} />;
}

export default async function TicketsPage() {
  return (
    <main className="p-8">
      <h1 className="text-3xl font-bold mb-6">Tickets</h1>
      <Tabs defaultValue="support">
        <TabsList className="mb-4">
          <TabsTrigger value="support">Support tickets</TabsTrigger>
          <TabsTrigger value="spot-check">Spot Check</TabsTrigger>
        </TabsList>
        <TabsContent value="support">
          <div className="flex space-x-6">
            <div className="flex-grow min-w-0 bg-white rounded-lg shadow p-6">
              <Suspense fallback={<SkeletonTable />}>
                <TicketsData />
              </Suspense>
            </div>
          </div>
        </TabsContent>
        <TabsContent value="spot-check">
          <div className="min-w-0 bg-white rounded-lg shadow p-6">
            <SpotCheckTab />
          </div>
        </TabsContent>
      </Tabs>
    </main>
  );
}
