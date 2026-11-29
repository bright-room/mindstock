import { Toast } from "../ui/Toast";
import { clearNotice, useNotice } from "./notice";

export function NoticeHost() {
  return <Toast message={useNotice()} onClose={clearNotice} />;
}
