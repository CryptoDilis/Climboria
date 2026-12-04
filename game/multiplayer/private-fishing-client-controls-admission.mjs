import {attachPrivateFishingClientTransport} from './private-fishing-client-transport.mjs';
import {connectPrivateGamePreview} from './private-game-preview-admission.mjs';

// The fishing Worker owns identity, ticket and authored bank selection.
export function connectPrivateFishingPreview(options){
 return connectPrivateGamePreview('fishing',attachPrivateFishingClientTransport,options);
}
