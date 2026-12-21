import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Every function that asks a provider takes exactly ONE object (types.ts: ProviderChatCall and the others). Model, system
// prompt, text and key are all strings: in a positional list a swapped call would still compile. The source text is read
// because `Function.length` does not count a parameter with a default value.

const DIR = join(process.cwd(), "src/server/llm");
/** Names like `geminiAnalyze`, `customCompleteStream` or `chatCompleteOnce`. */
const CALL_NAME = /(Complete|CompleteStream|Analyze)(Once)?$/;

function providerFunctions(): { name: string; parameters: number }[] {
  return readdirSync(DIR)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .flatMap((file) => {
      const source = ts.createSourceFile(file, readFileSync(join(DIR, file), "utf8"), ts.ScriptTarget.Latest);
      return source.statements
        .filter(ts.isFunctionDeclaration)
        .filter((fn) => CALL_NAME.test(fn.name?.text ?? ""))
        .map((fn) => ({ name: fn.name!.text, parameters: fn.parameters.length }));
    });
}

describe("Aufrufform der Anbieterfunktionen", () => {
  it("findet die Funktionen jedes Anbieters", () => {
    expect(providerFunctions().map((fn) => fn.name)).toEqual(
      expect.arrayContaining([
        "anthropicComplete",
        "anthropicCompleteStream",
        "anthropicAnalyze",
        "openaiComplete",
        "openaiCompleteStream",
        "openaiAnalyze",
        "geminiComplete",
        "geminiCompleteStream",
        "geminiAnalyze",
        "customComplete",
        "customCompleteStream",
        "zaiCompleteStream",
        "openAiCompatibleAnalyze",
      ])
    );
  });

  it("jede nimmt genau ein Objekt, nie eine Liste von Positionsparametern", () => {
    expect(providerFunctions().filter((fn) => fn.parameters !== 1)).toEqual([]);
  });
});
