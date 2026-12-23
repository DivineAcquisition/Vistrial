import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { AppFrame } from "./app-frame";

vi.mock("next/navigation", () => ({ usePathname: () => "/app", useRouter: () => ({ push: () => undefined }) }));

describe("the app on a server with no sign-in or backend settings", () => {
  it("says it is not connected, and draws no page that would ask a backend that is not there", () => {
    const Page = () => {
      throw new Error("A page was drawn.");
    };
    const html = renderToStaticMarkup(
      <AppFrame>
        <Page />
      </AppFrame>,
    );
    expect(html).toContain("connected here.");
  });
});
