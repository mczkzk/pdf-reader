import { useCallback, useState } from "react";

/** An open or closed state that is remembered between launches. */
export function useRememberedToggle(key: string, initial: boolean): [boolean, () => void] {
  const [open, setOpen] = useState(() => {
    const saved = localStorage.getItem(key);
    return saved === null ? initial : saved === "true";
  });
  const toggle = useCallback(() => {
    setOpen((current) => {
      localStorage.setItem(key, String(!current));
      return !current;
    });
  }, [key]);
  return [open, toggle];
}
