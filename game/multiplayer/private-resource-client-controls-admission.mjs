import {attachPrivateResourceClientTransport} from './private-resource-client-transport.mjs';
import {connectPrivateGamePreview} from './private-game-preview-admission.mjs';

// No caller-selected origin, protocol or socket adapter.
export function connectPrivateResourcePreview(options){
 return connectPrivateGamePreview('resource',attachPrivateResourceClientTransport,options);
}
