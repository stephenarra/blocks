import Link from "next/link";
import { useRouter } from "next/router";
import { Loader2, Plus, Shield } from "lucide-react";

import { api } from "@/utils/api";
import { Button } from "@/lib/ui/button";
import Layout from "@/components/home/Layout";
import ModelGrid from "@/components/home/ModelGrid";

export default function Dashboard() {
  const router = useRouter();
  const { data: models } = api.model.getMine.useQuery();

  const createModel = api.model.create.useMutation({
    onSuccess: (data) => {
      router.push(`/m/${data.id}/edit`);
    },
  });

  return (
    <Layout>
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between px-10 py-8 md:px-16">
        <h1 className="text-2xl font-bold">Models</h1>

        <div className="flex items-center gap-2">
          <Link
            href="/defense"
            className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-900 shadow-xs hover:bg-slate-50"
          >
            <Shield className="h-4 w-4 text-sky-600" aria-hidden="true" />
            <span>Tower Defense</span>
          </Link>

          <Button
            onClick={async () => {
              createModel.mutate();
            }}
            disabled={createModel.isLoading}
          >
            <Plus className="mr-2 w-4" />
            Create New
          </Button>
        </div>
      </div>

      {createModel.error && (
        <div className="flex items-center justify-center">
          <p>Something went wrong! {createModel.error.message}</p>
        </div>
      )}

      {models ? (
        <div className="mx-auto w-full max-w-7xl px-10 py-8 md:px-16">
          <ModelGrid models={models} getLink={(m) => `/m/${m.id}/edit`} />
        </div>
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      )}
    </Layout>
  );
}

Dashboard.requireAuth = true;
