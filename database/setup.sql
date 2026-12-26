-- Run once as the postgres superuser. Asks you to choose a password for the app's role.
\set ON_ERROR_STOP on
CREATE ROLE insightflow LOGIN;
\password insightflow
CREATE DATABASE insightflow OWNER insightflow ENCODING 'UTF8' TEMPLATE template0;
