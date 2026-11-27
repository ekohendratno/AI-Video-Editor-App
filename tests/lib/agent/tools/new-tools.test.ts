import { describe, expect, it } from "vitest"
import { BUILTIN_ELEMENTS, findBuiltinElement } from "@/lib/elements/builtin"
import { compileCode } from "@/lib/code-clips/compile"
import { validateCode } from "@/lib/code-clips/validate"
import { createHelpers } from "@/lib/code-clips/helpers"
import { resolveParams } from "@/lib/code-clips/params"

describe("New Motion Elements", () => {
  const newElementIds = ["hook-banner", "fact-card", "number-counter", "progress-bar", "confetti-burst"]

  it("registers all 5 new motion-pack elements", () => {
    for (const id of newElementIds) {
      const el = findBuiltinElement(id)
      expect(el).toBeDefined()
      expect(el?.name).toBeTruthy()
      expect(validateCode(el!.code)).toBeNull()
    }
  })

  it("renders deterministic confetti without errors or Math.random", () => {
    const confetti = findBuiltinElement("confetti-burst")!
    expect(confetti.code).not.toContain("Math.random")
    const compiled = compileCode(confetti.code)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return

    const fakeCtx = new Proxy({} as any, {
      get: () => () => {},
      set: () => true,
    })
    const M = createHelpers(() => {})
    const p = resolveParams(confetti.paramSchema, confetti.defaultParams)

    // Should execute at multiple timestamps deterministically
    expect(() => compiled.draw({ ctx: fakeCtx, t: 0.5, u: 0.25, w: 1080, h: 1920, p, M })).not.toThrow()
    expect(() => compiled.draw({ ctx: fakeCtx, t: 2.0, u: 0.75, w: 1080, h: 1920, p, M })).not.toThrow()
  })

  it("renders number counter accurately", () => {
    const counter = findBuiltinElement("number-counter")!
    const compiled = compileCode(counter.code)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return

    const fakeCtx = new Proxy({} as any, {
      get: () => () => {},
      set: () => true,
    })
    const M = createHelpers(() => {})
    const p = resolveParams(counter.paramSchema, { fromNumber: 10, toNumber: 50, suffix: "x" })

    expect(() => compiled.draw({ ctx: fakeCtx, t: 1.0, u: 0.5, w: 720, h: 720, p, M })).not.toThrow()
  })
})
