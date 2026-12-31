import { afterEach, beforeEach, describe, expect, jest, test } from "@jest/globals"

import { AdversaryAttack } from "../../../src/combat/engine/AdversaryAttack"
import { AdversaryComboAttack } from "../../../src/combat/engine/AdversaryComboAttack"
import { HeroAttack } from "../../../src/combat/engine/HeroAttack"
import type { SkillCheckResult } from "../../../src/combat/engine/roll/SkillCheck"
import { FocusSpellUtil } from "../../../src/model/actor/util/FocusSpellUtil"
import { appLang } from "../../../src/util/lang"

class TestAdversaryAttack extends AdversaryAttack {

  executeDamage() {
    return this.processDamageRoll({})
  }

}

class TestComboAttack extends AdversaryComboAttack {

  executeDamage() {
    return this.processDamageRoll({})
  }

}

class TestHeroAttack extends HeroAttack {

  executeDamage() {
    return this.processDamageRoll({})
  }

}

const save = (total: number): SkillCheckResult => ({
  skill: "reflex",
  skillName: "Reflex",
  difficulty: 10,
  critThreshold: 20,
  d20Count: 1,
  modifier: 0,
  favorHinder: "none",
  d20s: [total],
  d6s: [],
  total,
  outcome: total < 10 ? appLang.RollResult.failure : appLang.RollResult.success,
  success: total >= 10,
  rolls: [],
})

const damage = (total: number) => ({
  atkName: "Attack",
  dmgType: "physical",
  bonus: 0,
  total,
  armorPiercing: 0,
  rollSummaries: [],
  rolls: [],
})

describe("Focus after damage", () => {
  const target = {
    type: "hero",
    system: {
      health: { value: 100 },
      statuses: { toggles: { focusing: true } },
      parent: { update: jest.fn(async () => undefined) },
    },
  }
  const source = { system: { modifiers: {} } } as any
  let breakAll: jest.SpiedFunction<typeof FocusSpellUtil.breakAll>

  beforeEach(() => {
    ;(globalThis as any).canvas = {
      scene: {
        tokens: {
          get: (id: string) =>
            id === "target" ? { actor: target } : undefined,
        },
      },
    }
    breakAll = jest
      .spyOn(FocusSpellUtil, "breakAll")
      .mockResolvedValue(undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  test.each([
    { total: 5, amount: 1, breaks: true },
    { total: 4, amount: 20, breaks: true },
    { total: 6, amount: 20, breaks: false },
    { total: 10, amount: 20, breaks: false },
    { total: 5, amount: 0, breaks: false },
  ])(
    "checks save margin and applied damage: $total, $amount",
    async ({ total, amount, breaks }) => {
      const attack = new TestAdversaryAttack(
        source,
        {
          attackName: "Attack",
          dmgType: "physical",
          dice: [],
          saveTypes: ["reflex"],
          halfDamageOnSave: true,
        },
        ["target"],
      )
      attack.damageRoll!.result = damage(amount)
      attack.saveResults.target = save(total)
      await attack.executeDamage()
      expect(breakAll).toHaveBeenCalledTimes(breaks ? 1 : 0)
    },
  )

  test("does not treat missing, manual or defense results as a failed saving throw", async () => {
    const attack = new TestAdversaryAttack(
      source,
      {
        attackName: "Attack",
        dmgType: "physical",
        dice: [],
        saveTypes: ["reflex"],
      },
      ["target"],
    )
    attack.damageRoll!.result = damage(20)
    await attack.executeDamage()
    attack.saveResults.target = { ...save(5), isManual: true }
    await attack.executeDamage()
    attack.saveResults.target = save(5)
    attack.defenseArmorBonuses.target = 0
    await attack.executeDamage()
    expect(breakAll).not.toHaveBeenCalled()
  })

  test("uses each combo sub-attack's own save and damage", async () => {
    const attack = new TestComboAttack(
      source,
      {
        comboName: "Combo",
        subAttacks: [
          {
            name: "First",
            dmgType: "physical",
            dice: [],
            saveTypes: ["reflex"],
          },
          {
            name: "Second",
            dmgType: "physical",
            dice: [],
            saveTypes: ["reflex"],
          },
        ],
      },
      ["target"],
    )
    attack.subAttacks[0].damageRoll.result = damage(20)
    attack.subAttacks[0].saveResults.target = save(6)
    attack.subAttacks[1].damageRoll.result = damage(1)
    attack.subAttacks[1].saveResults.target = save(5)
    await attack.executeDamage()
    expect(breakAll).toHaveBeenCalledTimes(1)
  })

  test("does not combine a combo's damage and failed save from different sub-attacks", async () => {
    const attack = new TestComboAttack(
      source,
      {
        comboName: "Combo",
        subAttacks: [
          {
            name: "First",
            dmgType: "physical",
            dice: [],
            saveTypes: ["reflex"],
          },
          {
            name: "Second",
            dmgType: "physical",
            dice: [],
            saveTypes: ["reflex"],
          },
        ],
      },
      ["target"],
    )
    attack.subAttacks[0].damageRoll.result = damage(0)
    attack.subAttacks[0].saveResults.target = save(5)
    attack.subAttacks[1].damageRoll.result = damage(20)
    attack.subAttacks[1].saveResults.target = save(6)
    await attack.executeDamage()
    expect(breakAll).not.toHaveBeenCalled()
  })

  test("uses each target's own saving throw", async () => {
    const other = { ...target, system: { ...target.system } }
    ;(globalThis as any).canvas.scene.tokens.get = (id: string) =>
      id === "target"
        ? { actor: target }
        : id === "other"
          ? { actor: other }
          : undefined
    const attack = new TestAdversaryAttack(
      source,
      {
        attackName: "Attack",
        dmgType: "physical",
        dice: [],
        saveTypes: ["reflex"],
      },
      ["target", "other"],
    )
    attack.damageRoll!.result = damage(1)
    attack.saveResults.target = save(5)
    attack.saveResults.other = save(6)
    await attack.executeDamage()
    expect(breakAll).toHaveBeenCalledTimes(1)
    expect(breakAll).toHaveBeenCalledWith(target)
  })

  test("damage without a target saving throw does not break Focus", async () => {
    const attack = new TestHeroAttack("Attack", source as any, ["target"])
    attack.damageRoll = AdversaryAttack.build(source, {
      attackName: "Attack",
      dmgType: "physical",
      dice: [],
    }).damageRoll
    attack.damageRoll!.result = damage(20)
    await attack.executeDamage()
    expect(breakAll).not.toHaveBeenCalled()
  })
})
