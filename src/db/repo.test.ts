import { beforeEach, describe, expect, it } from 'vitest'
import { db, LIMITS } from './schema'
import type { Goal, Checkpoint } from './schema'
import {
  createGoal,
  getGoal,
  listGoals,
  updateGoal,
  deleteGoal,
  closeGoal,
  createCheckpoint,
  getCheckpoint,
  listCheckpointsByGoal,
  updateCheckpoint,
  deleteCheckpoint,
  createOperation,
  getOperation,
  listOperationsByCheckpoint,
  listOperationsByCycleDay,
  updateOperation,
  deleteOperation,
} from './repo'

beforeEach(async () => {
  await Promise.all([db.goals.clear(), db.checkpoints.clear(), db.operations.clear()])
})

function goalInput(overrides: Partial<Goal> = {}): Omit<Goal, 'id'> {
  return {
    directiveId: 1,
    title: 'Тестовая цель',
    essence: '',
    status: 'планируется',
    phase: 'разведка',
    depth: 1,
    influence: 'улучшение',
    horizon: null,
    startDeadline: null,
    reconStopRule: null,
    killCriteria: null,
    createdAt: '2026-01-01',
    closedAt: null,
    closeReason: null,
    ...overrides,
  }
}

function checkpointInput(goalId: string, overrides: Partial<Checkpoint> = {}): Omit<Checkpoint, 'id'> {
  return {
    goalId,
    idx: 0,
    title: 'Тестовый чек-поинт',
    plannedAt: null,
    actualAt: null,
    replicantOf: null,
    ...overrides,
  }
}

function operationInput(owner: { checkpointId?: string; cycleDayId?: string; procStepId?: string }) {
  return {
    checkpointId: owner.checkpointId ?? null,
    cycleDayId: owner.cycleDayId ?? null,
    procStepId: owner.procStepId ?? null,
    placeId: null,
    contactId: null,
    code: 'op-1',
    title: 'Тестовая операция',
    kind: 'работа' as const,
    status: 'не_начата' as const,
    energyCost: 1 as const,
    microVersion: null,
    afterId: null,
    tags: [],
    plannedFor: null,
    doneAt: null,
  }
}

describe('репозиторий целей', () => {
  it('создаёт и читает цель', async () => {
    const id = await createGoal(goalInput({ title: 'Выучить язык' }))
    const goal = await getGoal(id)
    expect(goal?.title).toBe('Выучить язык')
  })

  it('перечисляет все цели', async () => {
    await createGoal(goalInput())
    await createGoal(goalInput())
    const goals = await listGoals()
    expect(goals).toHaveLength(2)
  })

  it('обновляет цель', async () => {
    const id = await createGoal(goalInput({ status: 'планируется' }))
    await updateGoal(id, { status: 'активна' })
    const goal = await getGoal(id)
    expect(goal?.status).toBe('активна')
  })

  it('обновление несуществующей цели падает', async () => {
    await expect(updateGoal('нет-такой', { status: 'активна' })).rejects.toThrow()
  })

  it('удаление черновика каскадно удаляет чек-поинты и их операции', async () => {
    const goalId = await createGoal(goalInput({ status: 'планируется' }))
    const cpId = await createCheckpoint(checkpointInput(goalId))
    const opId = await createOperation(operationInput({ checkpointId: cpId }))

    await deleteGoal(goalId)

    expect(await getGoal(goalId)).toBeUndefined()
    expect(await db.checkpoints.get(cpId)).toBeUndefined()
    expect(await getOperation(opId)).toBeUndefined()
  })
})

describe('лимит активных целей при создании', () => {
  it(`${LIMITS.activeGoals + 1}-я активная цель не создаётся`, async () => {
    for (let i = 0; i < LIMITS.activeGoals; i++) {
      await createGoal(goalInput({ status: 'активна', depth: 1 }))
    }
    await expect(createGoal(goalInput({ status: 'активна', depth: 1 }))).rejects.toThrow()
  })

  it('вторая активная цель на глубине 2 не создаётся', async () => {
    await createGoal(goalInput({ status: 'активна', depth: 2 }))
    await expect(createGoal(goalInput({ status: 'активна', depth: 2 }))).rejects.toThrow()
  })

  it('цель в статусе спящая в лимите активных не считается', async () => {
    for (let i = 0; i < LIMITS.activeGoals; i++) {
      await createGoal(goalInput({ status: 'активна', depth: 1 }))
    }
    await expect(
      createGoal(goalInput({ status: 'спящая', depth: 1 })),
    ).resolves.not.toBeUndefined()
  })

  it('лимит считается только по целям «улучшение»: «поддержание» в него не входит', async () => {
    for (let i = 0; i < LIMITS.activeGoals; i++) {
      await createGoal(goalInput({ status: 'активна', depth: 1, influence: 'улучшение' }))
    }
    for (let i = 0; i < 3; i++) {
      await createGoal(goalInput({ status: 'активна', depth: 1, influence: 'поддержание' }))
    }

    // шестая цель роста не создаётся — лимит «улучшения» уже занят
    await expect(
      createGoal(goalInput({ status: 'активна', depth: 1, influence: 'улучшение' })),
    ).rejects.toThrow()

    // четвёртая цель поддержания создаётся — на неё лимит не распространяется
    await expect(
      createGoal(goalInput({ status: 'активна', depth: 1, influence: 'поддержание' })),
    ).resolves.not.toBeUndefined()
  })
})

describe('закрытие цели вместо удаления', () => {
  it('удаление черновика (статус планируется) проходит', async () => {
    const id = await createGoal(goalInput({ status: 'планируется' }))
    await expect(deleteGoal(id)).resolves.toBeUndefined()
  })

  it('удаление активной цели бросает ошибку', async () => {
    const id = await createGoal(goalInput({ status: 'активна', depth: 1 }))
    await expect(deleteGoal(id)).rejects.toThrow()
  })

  it('удаление завершённой цели бросает ошибку', async () => {
    const id = await createGoal(goalInput({ status: 'планируется' }))
    await closeGoal(id, 'завершена', null)
    await expect(deleteGoal(id)).rejects.toThrow()
  })

  it('удаление спящей цели бросает ошибку', async () => {
    const id = await createGoal(goalInput({ status: 'спящая', depth: 1 }))
    await expect(deleteGoal(id)).rejects.toThrow()
  })

  it('closeGoal проставляет исход и не трогает чек-поинты с операциями', async () => {
    const id = await createGoal(goalInput({ status: 'планируется' }))
    const cpId = await createCheckpoint(checkpointInput(id))
    const opId = await createOperation(operationInput({ checkpointId: cpId }))

    await closeGoal(id, 'закрыта_без_достижения', 'не срослось')

    const goal = await getGoal(id)
    expect(goal?.status).toBe('закрыта_без_достижения')
    expect(goal?.closeReason).toBe('не срослось')
    expect(goal?.closedAt).not.toBeNull()
    expect(await getCheckpoint(cpId)).toBeDefined()
    expect(await getOperation(opId)).toBeDefined()
  })
})

describe('репозиторий чек-поинтов', () => {
  it('создаёт чек-поинт и находит его по цели', async () => {
    const goalId = await createGoal(goalInput())
    await createCheckpoint(checkpointInput(goalId, { idx: 0, title: 'Первый' }))
    await createCheckpoint(checkpointInput(goalId, { idx: 1, title: 'Второй' }))

    const cps = await listCheckpointsByGoal(goalId)
    expect(cps.map((c) => c.title)).toEqual(['Первый', 'Второй'])
  })

  it('обновляет чек-поинт', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint(checkpointInput(goalId))
    await updateCheckpoint(cpId, { actualAt: '2026-02-01' })
    const cp = await db.checkpoints.get(cpId)
    expect(cp?.actualAt).toBe('2026-02-01')
  })

  it('удаление чек-поинта удаляет только его операции', async () => {
    const goalId = await createGoal(goalInput())
    const cpKeep = await createCheckpoint(checkpointInput(goalId))
    const cpDrop = await createCheckpoint(checkpointInput(goalId))
    const opKeep = await createOperation(operationInput({ checkpointId: cpKeep }))
    const opDrop = await createOperation(operationInput({ checkpointId: cpDrop }))

    await deleteCheckpoint(cpDrop)

    expect(await getOperation(opKeep)).toBeDefined()
    expect(await getOperation(opDrop)).toBeUndefined()
  })
})

describe('репозиторий операций — assertSingleOwner', () => {
  it('создаёт операцию ровно с одним владельцем', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint(checkpointInput(goalId))
    const opId = await createOperation(operationInput({ checkpointId: cpId }))
    const op = await getOperation(opId)
    expect(op?.checkpointId).toBe(cpId)
  })

  it('отклоняет операцию без владельца', async () => {
    await expect(createOperation(operationInput({}))).rejects.toThrow()
  })

  it('отклоняет операцию с двумя владельцами', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint(checkpointInput(goalId))
    await expect(
      createOperation(operationInput({ checkpointId: cpId, cycleDayId: 'день-1' })),
    ).rejects.toThrow()
  })

  it('отклоняет попытку добавить второго владельца через update', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint(checkpointInput(goalId))
    const opId = await createOperation(operationInput({ checkpointId: cpId }))

    await expect(updateOperation(opId, { cycleDayId: 'день-1' })).rejects.toThrow()

    const op = await getOperation(opId)
    expect(op?.cycleDayId).toBeNull()
  })

  it('позволяет сменить владельца, а не просто добавить', async () => {
    const goalId = await createGoal(goalInput())
    const cpA = await createCheckpoint(checkpointInput(goalId, { idx: 0 }))
    const cpB = await createCheckpoint(checkpointInput(goalId, { idx: 1 }))
    const opId = await createOperation(operationInput({ checkpointId: cpA }))

    await updateOperation(opId, { checkpointId: cpB })

    const op = await getOperation(opId)
    expect(op?.checkpointId).toBe(cpB)
  })

  it('находит операции по чек-поинту и по дню цикла', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint(checkpointInput(goalId))
    await createOperation(operationInput({ checkpointId: cpId }))
    await createOperation(operationInput({ cycleDayId: 'день-42' }))

    expect(await listOperationsByCheckpoint(cpId)).toHaveLength(1)
    expect(await listOperationsByCycleDay('день-42')).toHaveLength(1)
  })

  it('удаляет операцию', async () => {
    const goalId = await createGoal(goalInput())
    const cpId = await createCheckpoint(checkpointInput(goalId))
    const opId = await createOperation(operationInput({ checkpointId: cpId }))
    await deleteOperation(opId)
    expect(await getOperation(opId)).toBeUndefined()
  })
})
