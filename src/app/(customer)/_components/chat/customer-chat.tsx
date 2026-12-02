"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CalendarCheckIcon } from "@phosphor-icons/react/dist/ssr/CalendarCheck";
import { CheersIcon } from "@phosphor-icons/react/dist/ssr/Cheers";
import { SuitcaseRollingIcon } from "@phosphor-icons/react/dist/ssr/SuitcaseRolling";
import { TrashIcon } from "@phosphor-icons/react/dist/ssr/Trash";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import { askCustomerChat } from "@/app/actions/customer-chat";
import { LoadingLink } from "@/app/components/loading-navigation";
import { Icon } from "@/app/components/ui-icon";
import { createClient } from "@/lib/supabase/client";
import { MESSAGE_LIMIT, type ChatContext, type ChatLink } from "@/lib/chat/language";
import styles from "./customer-chat.module.css";

const suggestions = [
  { question: "Tour miền Bắc có gì?", Glyph: SuitcaseRollingIcon },
  { question: "Tư vấn Tour đoàn", Glyph: null },
  { question: "Tổ chức Gala Dinner", Glyph: CheersIcon },
  { question: "Xem booking của tôi", Glyph: CalendarCheckIcon },
];
const chatPages = new Set(["/", "/tours", "/services", "/gioi-thieu"]);
const dragon = "/loading/dragon.webp";
const brandLogo = "/brand/arttravel-logo.webp";

type Message = { id: number; from: "customer" | "assistant"; text: string; links?: ChatLink[]; error?: boolean };

export function CustomerChat() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const visible = chatPages.has(pathname.replace(/\/$/, "") || "/");
  const panelOpen = visible && open;
  const [hasOpened, setHasOpened] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState<string>();
  const context = useRef<ChatContext>({});
  const sequence = useRef(0);
  const epoch = useRef(0);
  const sending = useRef(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const savedScrollTop = useRef(0);
  const lastScrollContent = useRef({ messages, pending });

  function clear() {
    epoch.current++;
    context.current = {};
    sending.current = false;
    setMessages([]);
    setDraft("");
    setRetry(undefined);
    setPending(false);
  }

  useEffect(() => {
    let userId: string | null | undefined;
    const { data: { subscription } } = createClient().auth.onAuthStateChange((event, session) => {
      const nextId = session?.user.id ?? null;
      if (event === "SIGNED_OUT" || (userId !== undefined && userId !== nextId)) clear();
      userId = nextId;
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!panelOpen) return;
    const focusTarget = window.matchMedia("(max-width: 640px)").matches ? dismiss : input;
    focusTarget.current?.focus({ preventScroll: true });
  }, [panelOpen]);

  useEffect(() => {
    const list = transcript.current;
    if (!panelOpen || !list) return;
    if (lastScrollContent.current.messages === messages && lastScrollContent.current.pending === pending) {
      list.scrollTop = savedScrollTop.current;
      return;
    }
    lastScrollContent.current = { messages, pending };
    const last = list.querySelector('[role="log"]')?.lastElementChild;
    if (!pending && last && last.getBoundingClientRect().height > list.clientHeight) {
      list.scrollTop += last.getBoundingClientRect().top - list.getBoundingClientRect().top;
    } else {
      list.scrollTop = list.scrollHeight;
    }
  }, [panelOpen, messages, pending]);

  function close(restoreFocus = true) {
    savedScrollTop.current = transcript.current?.scrollTop ?? 0;
    setOpen(false);
    if (restoreFocus) launcher.current?.focus({ preventScroll: true });
  }

  async function send(question: string, isRetry = false) {
    const message = question.trim();
    if (sending.current || !message || message.length > MESSAGE_LIMIT) return;
    const currentEpoch = epoch.current;
    sending.current = true;
    setPending(true);
    setDraft("");
    setRetry(undefined);
    if (!isRetry) {
      const id = sequence.current++;
      setMessages((existing) => [...existing.slice(-59), { id, from: "customer", text: message }]);
    }

    try {
      const result = await askCustomerChat(message, context.current);
      if (currentEpoch !== epoch.current) return;
      const id = sequence.current++;
      if (!result.error) context.current = result.context;
      setMessages((existing) => [...existing, { id, from: "assistant", text: result.text, links: result.links, error: result.error }]);
      if (result.error) setRetry(message);
    } catch {
      if (currentEpoch !== epoch.current) return;
      const id = sequence.current++;
      setMessages((existing) => [...existing, { id, from: "assistant", text: "Chưa thể gửi câu hỏi. Bạn thử lại nhé.", error: true }]);
      setRetry(message);
    } finally {
      if (currentEpoch === epoch.current) {
        setPending(false);
        sending.current = false;
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(draft);
  }

  if (!visible) return null;

  return (
    <aside className={styles.widget} aria-label="Hỗ trợ ArtTravel">
      {hasOpened ? (
        <section
          id="arttravel-chat-panel"
          role="dialog"
          aria-labelledby="arttravel-chat-title"
          className={styles.panel}
          hidden={!open}
          inert={!open}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            close();
          }}
        >
          <header className={styles.header}>
            <h2 id="arttravel-chat-title">
              <Image className={styles.headerLogo} src={brandLogo} alt="" width={2500} height={875} sizes="(max-width: 640px) 42vw, 184px" />
              <span className="sr-only">Trợ lý ArtTravel</span>
            </h2>
            <div className={styles.headerActions}>
              <button type="button" onClick={() => { clear(); input.current?.focus(); }} disabled={!messages.length && !draft && !pending}>
                <TrashIcon aria-hidden="true" size={20} /> Xóa chat
              </button>
              <button ref={dismiss} type="button" aria-label="Đóng trợ lý" onClick={() => close()} className={styles.close}>
                <XIcon aria-hidden="true" size={22} weight="bold" />
              </button>
            </div>
          </header>
          <div ref={transcript} className={styles.transcript}>
            <div role="log" aria-label="Tin nhắn" aria-live="polite" className={styles.messages}>
              <div className={styles.greeting}>
                {open ? <Image src={dragon} alt="" width={76} height={76} unoptimized /> : <Icon name="chat" size="lg" />}
                <p>Chào bạn! Bạn có thể nhắn “đi biển cuối tuần” hoặc “tour dưới 3 triệu”. Mình cũng có thể tư vấn Tour đoàn và Sự kiện.</p>
              </div>
              {messages.map((message) => (
                <div className={styles[message.from]} key={message.id} data-error={message.error || undefined}>
                  <span className="sr-only">{message.from === "customer" ? "Bạn: " : "ArtTravel: "}</span>
                  <p className={styles.bubble}>{message.text}</p>
                  {message.links?.length ? (
                    <ul className={styles.links}>
                      {message.links.map((link) => (
                        <li key={link.href}>
                          <LoadingLink href={link.href} prefetch={false} onClick={() => close(false)}>
                            <span><strong>{link.label}</strong>{link.detail && <small>{link.detail}</small>}</span>
                            <Icon name="arrow-right" size="sm" />
                          </LoadingLink>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
            </div>
            {pending && <p className={styles.status} role="status">Đang tra cứu…</p>}
            {retry && !pending && <button type="button" className={styles.chip} onClick={() => void send(retry, true)}>Thử lại</button>}
            {!messages.length && (
              <div className={styles.suggestions} aria-label="Câu hỏi gợi ý">
                {suggestions.map(({ question, Glyph }) => (
                  <button key={question} type="button" className={styles.suggestion} onClick={() => void send(question)}>
                    <span className={styles.suggestionIcon}>
                      {Glyph ? <Glyph aria-hidden="true" size={24} /> : <Icon name="users" size="lg" />}
                    </span>
                    <span>{question}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <form className={styles.composer} onSubmit={submit}>
            <input ref={input} value={draft} maxLength={MESSAGE_LIMIT} onChange={(event) => setDraft(event.target.value)}
              aria-label="Câu hỏi của bạn" placeholder="Nhập câu hỏi…" autoComplete="off" />
            <button type="submit" disabled={pending || !draft.trim()}>Gửi</button>
          </form>
        </section>
      ) : null}
      <button
        ref={launcher}
        type="button"
        className={styles.launcher}
        aria-expanded={open}
        aria-controls={hasOpened ? "arttravel-chat-panel" : undefined}
        aria-label={open ? "Đóng ArtTravel Assistant" : "Mở ArtTravel Assistant"}
        onClick={() => {
          if (open) close();
          else {
            setHasOpened(true);
            setOpen(true);
          }
        }}
      >
        {open ? <Image src={dragon} alt="" width={76} height={76} unoptimized /> : <Icon name="chat" size="lg" />}
      </button>
    </aside>
  );
}
