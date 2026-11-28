import { useMutation } from "@tanstack/react-query";
import { CheckIcon, LoaderCircleIcon, Share2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { shareSession } from "@/components/session/queries";

/** Writes to the clipboard, falling back to a prompt-free manual copy state. */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Mints a read-only link to this session's feedback and copies it. Anyone with
 * the link can open it without signing in, so the button says so rather than
 * implying the link is private to the recipient.
 */
export function ShareButton({ sessionId }: { sessionId: string }) {
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const share = useMutation({
    mutationFn: async () => {
      const token = await shareSession(sessionId);
      const url = `${window.location.origin}/shared/${token}`;

      return { url, copied: await copy(url) };
    },
    onSuccess: (result) => {
      setLink(result.url);
      setCopied(result.copied);
    },
  });

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timer = setTimeout(() => setCopied(false), 2500);

    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="outline"
        data-testid="share-feedback"
        onClick={() => share.mutate()}
        disabled={share.isPending}
      >
        {share.isPending ? (
          <LoaderCircleIcon className="animate-spin" aria-hidden />
        ) : copied ? (
          <CheckIcon data-icon="inline-start" />
        ) : (
          <Share2Icon data-icon="inline-start" />
        )}
        {copied ? "Link copied" : "Share"}
      </Button>

      {share.isError ? (
        <p className="text-xs text-destructive">{share.error.message}</p>
      ) : null}

      {link && !copied ? (
        <input
          readOnly
          value={link}
          data-testid="share-link"
          aria-label="Shareable feedback link"
          onFocus={(event) => event.currentTarget.select()}
          className="w-72 rounded-md border bg-muted/40 px-2 py-1 text-xs"
        />
      ) : null}
    </div>
  );
}
