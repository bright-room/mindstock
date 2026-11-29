import Snackbar from "@mui/material/Snackbar";
import { clearNotice, useNotice } from "./notice";

export function NoticeHost() {
  const message = useNotice();
  return (
    <Snackbar open={message !== null} message={message} autoHideDuration={6000} onClose={clearNotice} />
  );
}
