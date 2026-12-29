/**
 * Reads the three things Halo 2 posts to `/upload_server/stats.ashx`, once inflated.
 * The layouts themselves are in `v02_09_27_09809.ts`.
 */
import type { c } from '@craftycodie/cstruct';
import {
    s_lsp_campaign_level_complete_results,
    s_lsp_game_results,
    s_network_web_event,
    s_network_web_event_local_payload,
    s_network_web_event_remote_payload,
    type s_xuid,
} from './v02_09_27_09809';

/** The low bits of an original Xbox XUID's flags number the guests signed in under an account. */
const XONLINE_USER_GUEST_MASK = 0x00000003;

export const xuid_is_guest = (xuid: s_xuid) => (xuid.user_flags & XONLINE_USER_GUEST_MASK) !== 0;

export type halo2_read_result<T> = { ok: true; value: T } | { ok: false; error: string };

function attempt<T>(read: () => T): halo2_read_result<T> {
    try {
        return { ok: true, value: read() };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
}

const little_endian = { endian: 'little' } as const;

/** A multiplayer post-game carnage report (`application/x-halo2pcr`), once inflated. */
export const read_halo2_game_results = (buffer: Uint8Array) =>
    attempt(() => s_lsp_game_results.read(buffer, little_endian));

/** A campaign level completion (`application/x-halo2campaign`), once inflated. */
export const read_halo2_campaign_results = (buffer: Uint8Array) =>
    attempt(() => s_lsp_campaign_level_complete_results.read(buffer, little_endian));

/** A cheater report (`application/x-halo2event`), once inflated, with the payload its type names. */
export const read_halo2_web_event = (buffer: Uint8Array) => attempt(() => {
    const event = s_network_web_event.read(buffer, little_endian);
    const known = event.version === 1 && event.payload_version === 1;
    return {
        ...event,
        local_cheater: known && event.event_type === 'lch2'
            ? s_network_web_event_local_payload.read(event.payload, little_endian)
            : null,
        remote_cheater: known && event.event_type === 'rch2'
            ? s_network_web_event_remote_payload.read(event.payload, little_endian)
            : null,
    };
});

export type halo2_game_results = c.infer<typeof s_lsp_game_results>;
export type halo2_campaign_results = c.infer<typeof s_lsp_campaign_level_complete_results>;
export type halo2_web_event = Extract<ReturnType<typeof read_halo2_web_event>, { ok: true }>['value'];

/** The entries a section's stated count says are filled, for an array of fixed capacity. */
export const counted = <T>(items: readonly T[], count: number) =>
    items.slice(0, Math.max(0, Math.min(count, items.length)));
