/** mm:ss for timers and transcript timestamps. */
export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function formatDateTime(ms: number): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(ms));
}

export function sexLabel(sex: "male" | "female" | "diverse"): string {
  switch (sex) {
    case "male":
      return "Male";
    case "female":
      return "Female";
    case "diverse":
      return "Diverse";
  }
}
