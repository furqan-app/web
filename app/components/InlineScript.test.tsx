import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InlineScript, escapeInlineScript } from "./InlineScript";

describe("InlineScript", () => {
  it("wraps an inline script in a hidden span for parse-time execution without a React <script> element", () => {
    const html = renderToStaticMarkup(
      <InlineScript code="window.__fqTest=1;" />,
    );
    expect(html).toBe(
      '<span hidden=""><script>window.__fqTest=1;</script></span>',
    );

    const element = InlineScript({ code: "window.__fqTest=1;" });
    expect(element.type).toBe("span");
    expect(element.props.hidden).toBe(true);
    expect(element.props.suppressHydrationWarning).toBe(true);
  });

  it("escapes case-insensitive closing script tags", () => {
    expect(escapeInlineScript('var s="</script></SCRIPT>";')).toBe(
      'var s="<\\/script><\\/SCRIPT>";',
    );
  });
});
