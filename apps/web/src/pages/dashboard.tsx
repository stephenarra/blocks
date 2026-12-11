import { useState } from "react";
import { useRouter } from "next/router";
import { KeyRound, Loader2, Plus } from "lucide-react";

import { api } from "@/utils/api";
import { Button } from "@/lib/ui/button";
import Layout from "@/components/home/Layout";
import ModelGrid from "@/components/home/ModelGrid";
import { McpKeysDialog } from "@/components/shared/McpKeysDialog";

export default function Dashboard() {
  const router = useRouter();
  const [mcpKeysOpen, setMcpKeysOpen] = useState(false);
  const { data: models, isError } = api.model.getMine.useQuery();

  const createModel = api.model.create.useMutation({
    onSuccess: (data) => {
      router.push(`/m/${data.id}/edit`);
    },
  });

  return (
    <Layout>
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-8 sm:px-8">
        <h1 className="text-2xl font-bold tracking-tight">Your models</h1>

        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setMcpKeysOpen(true)}>
            <KeyRound className="mr-2 h-4 w-4" aria-hidden="true" />
            AI / MCP Keys
          </Button>
          <Button
            onClick={() => createModel.mutate()}
            disabled={createModel.isLoading}
          >
            <Plus className="mr-2 w-4" />
            New model
          </Button>
        </div>
      </div>

      <McpKeysDialog open={mcpKeysOpen} onOpenChange={setMcpKeysOpen} />

      {createModel.error && (
        <p
          role="alert"
          className="mx-auto w-full max-w-7xl px-5 text-sm text-rose-700 sm:px-8"
        >
          Couldn’t create a model. Try again.
        </p>
      )}

      {isError ? (
        <p
          role="alert"
          className="mx-auto w-full max-w-7xl px-5 text-sm text-rose-700 sm:px-8"
        >
          Couldn’t load your models.
        </p>
      ) : models ? (
        <div className="mx-auto w-full max-w-7xl px-5 pb-8 sm:px-8">
          {models.length ? (
            <ModelGrid models={models} getLink={(m) => `/m/${m.id}/edit`} />
          ) : (
            <p className="text-sm text-slate-600">
              You haven’t made any models yet.
            </p>
          )}
        </div>
      ) : (
        <div
          role="status"
          aria-label="Loading models"
          className="flex w-full justify-center py-8"
        >
          <Loader2 aria-hidden="true" className="h-8 w-8 animate-spin" />
        </div>
      )}
    </Layout>
  );
}

Dashboard.requireAuth = true;
