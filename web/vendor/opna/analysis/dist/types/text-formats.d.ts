import type { ADPCMSample, FMVoice, SSGInstrument, VoiceKind } from './types.ts';
/** A copy-ready text format for one kind of sound. */
export interface TextFormat<V> {
    label: string;
    render: (voice: V) => string;
    /** One-line explanation for the user. */
    note: string;
}
declare const chList: (V: FMVoice) => string;
declare const sChan: (V: SSGInstrument) => string;
export declare const FM_FORMATS: {
    pmd: {
        label: string;
        render: (V: FMVoice) => string;
        note: string;
    };
    mucom: {
        label: string;
        render: (V: FMVoice) => string;
        note: string;
    };
    regs: {
        label: string;
        render: (V: FMVoice) => string;
        note: string;
    };
};
export declare const SSG_FORMATS: {
    frames: {
        label: string;
        render: (V: SSGInstrument) => string;
        note: string;
    };
    macro: {
        label: string;
        render: (V: SSGInstrument) => string;
        note: string;
    };
    regs: {
        label: string;
        render: (V: SSGInstrument) => string;
        note: string;
    };
};
export declare const ADPCM_FORMATS: {
    setup: {
        label: string;
        render: (V: ADPCMSample) => string;
        note: string;
    };
    hex: {
        label: string;
        render: (V: ADPCMSample) => string;
        note: string;
    };
};
/** Every text format, by sound kind. */
export declare const TEXT_FORMATS: {
    readonly fm: {
        pmd: {
            label: string;
            render: (V: FMVoice) => string;
            note: string;
        };
        mucom: {
            label: string;
            render: (V: FMVoice) => string;
            note: string;
        };
        regs: {
            label: string;
            render: (V: FMVoice) => string;
            note: string;
        };
    };
    readonly ssg: {
        frames: {
            label: string;
            render: (V: SSGInstrument) => string;
            note: string;
        };
        macro: {
            label: string;
            render: (V: SSGInstrument) => string;
            note: string;
        };
        regs: {
            label: string;
            render: (V: SSGInstrument) => string;
            note: string;
        };
    };
    readonly adp: {
        setup: {
            label: string;
            render: (V: ADPCMSample) => string;
            note: string;
        };
        hex: {
            label: string;
            render: (V: ADPCMSample) => string;
            note: string;
        };
    };
};
export type TextFormatId<K extends VoiceKind> = keyof (typeof TEXT_FORMATS)[K];
export { chList as fmChannelList, sChan as ssgChannelList };
