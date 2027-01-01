FROM node:26.15.0-bookworm-slim

# TLC, the checker, ships inside the Apalache archive.
ARG APALACHE_VERSION=0.56.1
ARG APALACHE_SHA256=91125e5a3646b9c9d3a7d921d3323f321fac5071909f72b3960c66ff2f998ee1

RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates curl openjdk-17-jre-headless

ENV QUINT_HOME=/opt/quint
RUN dist="$QUINT_HOME/apalache-dist-$APALACHE_VERSION" \
  && mkdir -p "$dist" \
  && curl --fail --silent --show-error --location --retry 3 --output /tmp/apalache.tgz \
    "https://github.com/apalache-mc/apalache/releases/download/v$APALACHE_VERSION/apalache.tgz" \
  && echo "$APALACHE_SHA256  /tmp/apalache.tgz" | sha256sum --check \
  && tar -xzf /tmp/apalache.tgz -C "$dist"

WORKDIR /formal
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
ENV PATH="/formal/node_modules/.bin:$PATH" APALACHE_VERSION=$APALACHE_VERSION

COPY live-qa.qnt tlc-config.json check.sh ./
USER node
CMD ["bash", "check.sh"]
