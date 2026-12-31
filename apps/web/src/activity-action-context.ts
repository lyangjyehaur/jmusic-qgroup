import { createContext, useContext } from 'react';

export const ActivityActionContext = createContext(false);
export const useActivityAction = () => useContext(ActivityActionContext);

export const ParticipantView=createContext(false);
export const useParticipantView=()=>useContext(ParticipantView);
