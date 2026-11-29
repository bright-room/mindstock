import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { CreateHouseholdDialog } from "./CreateHouseholdDialog";

afterEach(cleanup);

describe("CreateHouseholdDialog", () => {
  it("閉じて開き直すと世帯名が空に戻る", async () => {
    const api = { POST: vi.fn() } as unknown as Api;
    const tree = (open: boolean) => (
      <QueryClientProvider client={client}>
        <AppContextProvider api={api} auth={{} as Auth}>
          <CreateHouseholdDialog open={open} onClose={vi.fn()} onCreated={vi.fn()} />
        </AppContextProvider>
      </QueryClientProvider>
    );
    const client = new QueryClient();
    const { rerender } = render(tree(true));
    await userEvent.type(screen.getByLabelText("世帯名"), "わたしの家");
    expect((screen.getByLabelText("世帯名") as HTMLInputElement).value).toBe("わたしの家");
    rerender(tree(false));
    await waitFor(() => expect(screen.queryByLabelText("世帯名")).toBeNull());
    rerender(tree(true));
    expect((screen.getByLabelText("世帯名") as HTMLInputElement).value).toBe("");
  });
});
