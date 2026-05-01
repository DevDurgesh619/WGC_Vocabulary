import type { LessonDay } from "@/lib/lessons";

export function LessonView({ lesson }: { lesson: LessonDay }) {
  return (
    <>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-brand sm:text-4xl">
        {lesson.theme}
      </h1>
      {lesson.intro_text && (
        <p className="mt-3 whitespace-pre-line text-slate-600">
          {lesson.intro_text}
        </p>
      )}
      {lesson.instructions && (
        <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          <p className="whitespace-pre-line">{lesson.instructions}</p>
        </div>
      )}

      <div className="mt-10 space-y-8">
        {lesson.clusters.map((c) => (
          <section
            key={c.id}
            className={`rounded-lg border p-6 shadow-sm ${
              c.is_contrast
                ? "border-brand-accent/40 bg-brand-accent/5"
                : "border-slate-200 bg-white"
            }`}
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-accent">
              Cluster {c.code}
              {c.is_contrast ? " · Contrast" : ""}
            </p>
            <h2 className="mt-1 text-xl font-semibold text-brand">{c.label}</h2>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="pb-2 pr-4">Word</th>
                    <th className="pb-2 pr-4">POS / Origin</th>
                    <th className="pb-2">Meaning</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {c.words.map((w, i) => (
                    <tr key={`${c.id}-${i}`}>
                      <td className="py-2 pr-4 font-medium text-slate-900">
                        {w.word}
                      </td>
                      <td className="py-2 pr-4 text-slate-500">
                        {w.pos || w.origin || ""}
                      </td>
                      <td className="py-2 text-slate-700">{w.meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {c.memory_hook && (
              <p className="mt-4 text-sm text-slate-700">
                <span className="mr-1">💡</span>
                {c.memory_hook}
              </p>
            )}
            {c.sample_sentence && (
              <p className="mt-2 text-sm italic text-slate-600">
                <span className="mr-1">✍️</span>
                {c.sample_sentence}
              </p>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
