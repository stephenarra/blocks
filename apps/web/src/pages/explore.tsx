import { Loader2 } from "lucide-react";
import { api } from "@/utils/api";
import Layout from "@/components/home/Layout";
import ModelGrid from "@/components/home/ModelGrid";
import Pagination from "@/components/shared/Pagination";
import { useState } from "react";

const LIMIT = 16;

export default function Explore() {
  const [page, setPage] = useState(0);
  const { data, isError } = api.model.getPublished.useQuery({
    limit: LIMIT,
    page,
  });

  return (
    <Layout>
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-8 sm:px-8">
        <h1 className="text-2xl font-bold tracking-tight">Explore models</h1>
      </div>
      <div className="mx-auto w-full max-w-7xl px-5 pb-8 sm:px-8">
        {isError ? (
          <p role="alert" className="text-sm text-rose-700">
            Couldn’t load models.
          </p>
        ) : data?.data.length ? (
          <>
            <ModelGrid models={data.data} />
            <Pagination
              className="my-4"
              limit={LIMIT}
              page={page}
              total={data.count}
              onPageChange={setPage}
            />
          </>
        ) : data ? (
          <p className="text-sm text-slate-600">No published models yet.</p>
        ) : (
          <div
            role="status"
            aria-label="Loading models"
            className="flex h-full w-full items-center justify-center"
          >
            <Loader2 aria-hidden="true" className="h-8 w-8 animate-spin" />
          </div>
        )}
      </div>
    </Layout>
  );
}
