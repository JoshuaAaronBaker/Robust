import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { stageOptions } from '@/lib/db/schema';
import { redirect } from 'next/navigation';
import { CONFIGURABLE_STAGES } from '@/lib/workflow/stages';
import {
  createStageOption,
  updateStageOption,
  setStageOptionActive,
  moveStageOption,
} from '@/lib/actions/config';

export default async function StageOptionsPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'admin') redirect('/');

  const allOptions = await db
    .select()
    .from(stageOptions)
    .orderBy(stageOptions.position);

  // Group options by stage key (stage definitions are fixed in code — ADR 0002).
  const byStage = new Map<string, typeof allOptions>();
  for (const option of allOptions) {
    const list = byStage.get(option.stageKey) ?? [];
    list.push(option);
    byStage.set(option.stageKey, list);
  }

  return (
    <main className="mx-auto max-w-3xl p-8">
      <a href="/admin/config" className="text-sm text-gray-500 hover:underline">
        ← Configuration
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">Stage Options</h1>
      <p className="mb-8 text-sm text-gray-600">
        Dropdown option values for each workflow stage. Stages themselves are fixed
        in code (ADR 0002) — only these option values are editable.
      </p>

      <div className="space-y-10">
        {CONFIGURABLE_STAGES.map((stage) => {
          const options = byStage.get(stage.stageKey) ?? [];
          return (
            <section key={stage.stageKey}>
              <h2 className="mb-3 text-lg font-semibold">
                <span className="text-gray-400">{stage.number}.</span> {stage.name}
              </h2>

              {options.length === 0 ? (
                <p className="mb-3 text-sm italic text-gray-400">No options yet.</p>
              ) : (
                <ul className="mb-3 space-y-1">
                  {options.map((o, i) => (
                    <li key={o.id} className="flex items-center gap-2 text-sm">
                      <span className="flex gap-1">
                        <form action={moveStageOption.bind(null, o.id, 'up')}>
                          <button
                            type="submit"
                            disabled={i === 0}
                            className="px-1 text-gray-500 hover:text-blue-600 disabled:opacity-25"
                            aria-label="Move up"
                          >
                            ↑
                          </button>
                        </form>
                        <form action={moveStageOption.bind(null, o.id, 'down')}>
                          <button
                            type="submit"
                            disabled={i === options.length - 1}
                            className="px-1 text-gray-500 hover:text-blue-600 disabled:opacity-25"
                            aria-label="Move down"
                          >
                            ↓
                          </button>
                        </form>
                      </span>
                      <form action={updateStageOption.bind(null, o.id)} className="flex items-center gap-2">
                        <input
                          name="label"
                          defaultValue={o.label}
                          required
                          className={`rounded border px-2 py-1 ${o.isActive ? '' : 'text-gray-400 line-through'}`}
                        />
                        <button type="submit" className="text-blue-600 hover:underline">
                          Save
                        </button>
                      </form>
                      <form action={setStageOptionActive.bind(null, o.id, !o.isActive)}>
                        <button type="submit" className="text-gray-500 hover:underline">
                          {o.isActive ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}

              <form action={createStageOption} className="flex max-w-md items-center gap-2">
                <input type="hidden" name="stageKey" value={stage.stageKey} />
                <input
                  name="label"
                  required
                  placeholder="New option…"
                  className="flex-1 rounded border px-2 py-1 text-sm"
                />
                <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700">
                  Add
                </button>
              </form>
            </section>
          );
        })}
      </div>
    </main>
  );
}
