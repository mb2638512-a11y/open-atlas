FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm install --no-audit --no-fund
COPY . .
ARG VITE_MAP_STYLE_URL=https://tiles.openfreemap.org/styles/liberty
ARG VITE_NOMINATIM_URL=https://nominatim.openstreetmap.org
ARG VITE_OSRM_URL=https://router.project-osrm.org
ARG VITE_SHARING_API_URL=
ENV VITE_MAP_STYLE_URL=${VITE_MAP_STYLE_URL}
ENV VITE_NOMINATIM_URL=${VITE_NOMINATIM_URL}
ENV VITE_OSRM_URL=${VITE_OSRM_URL}
ENV VITE_SHARING_API_URL=${VITE_SHARING_API_URL}
RUN npm run build

FROM nginx:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
