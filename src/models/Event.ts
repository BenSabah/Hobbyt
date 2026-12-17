export interface Event {
    id: string;
    name: string;
    time: number;
    location: string;
    activity: string;
    img: string;
    ownerUid: string;
    ownerUsername?: string;
}
