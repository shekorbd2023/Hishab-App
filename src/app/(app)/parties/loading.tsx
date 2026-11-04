import PageLoading from "@/components/PageLoading";

// Two-pane screen: keep the list, show the skeleton only in the detail pane.
export default function Loading() {
  return <PageLoading pane />;
}
