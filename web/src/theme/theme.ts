import { createTheme } from "@mui/material/styles";

export const theme = createTheme({
  cssVariables: true,
  palette: {
    primary: { main: "#E8833A" },
  },
  typography: {
    fontFamily: '"Noto Sans JP", system-ui, sans-serif',
  },
});
