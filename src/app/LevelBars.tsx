const STEPS = [0.02, 0.08, 0.16, 0.28, 0.45];

export function LevelBars({ level }: { level: number }) {
  return (
    <span className="bars" aria-hidden="true">
      {STEPS.map((step) => (
        <span key={step} className={level >= step ? "lit" : ""} />
      ))}
    </span>
  );
}
