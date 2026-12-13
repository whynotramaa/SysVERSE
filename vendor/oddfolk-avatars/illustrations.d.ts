export type Traits = Record<string, string>;
export declare const paper: string[];
export declare function dice(seed: string): (key: string, max: number) => number;
type Dice = ReturnType<typeof dice>;
export declare const humanOptions: {
    gender: string[];
    hair: string[];
    glasses: string[];
    mouth: string[];
    extra: string[];
};
export declare function portrait(roll: Dice, t: Traits, ink?: boolean): string;
export declare function faceCount(): number;
export declare const robotOptions: {
    eyes: string[];
    antenna: string[];
};
export declare function robot(r: Dice, t: Traits): string;
export declare function pixel(r: Dice, t: Traits): string;
export declare const monsterOptions: {
    ears: string[];
    eyes: string[];
};
export declare function creature(r: Dice, t: Traits): string;
export declare function vista(r: Dice): string;
export declare function abstract(r: Dice, id: string, key: string): string;
export declare function initials(seed: string, bg: string): string;
export declare const printOptions: {
    hair: string[];
    eyes: string[];
    glasses: string[];
    mouth: string[];
};
export declare function printed(r: Dice, t: Traits, key: string): string;
export {};
