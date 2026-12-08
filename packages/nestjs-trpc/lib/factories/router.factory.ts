import { Inject, Injectable } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { InstanceWrapper } from '@nestjs/core/injector/instance-wrapper';
import { camelCase } from 'lodash';
import {
  MIDDLEWARES_KEY,
  ROUTER_METADATA_KEY,
  TRPC_LOGGER,
} from '../trpc.constants';
import {
  RouterInstance,
  TRPCPublicProcedure,
  TRPCRouter,
} from '../interfaces/factory.interface';
import { TRPCMiddleware } from '../interfaces';
import { ProcedureFactory } from './procedure.factory';
import { Class, Constructor } from 'type-fest';

@Injectable()
export class RouterFactory {
  constructor(
    @Inject(TRPC_LOGGER) private readonly logger: LoggerService,
    @Inject(ModulesContainer)
    private readonly modulesContainer: ModulesContainer,
    private readonly procedureFactory: ProcedureFactory,
  ) {}

  getRouters(): Array<RouterInstance> {
    const routers: Array<RouterInstance> = [];

    this.modulesContainer.forEach((moduleRef) => {
      moduleRef.providers.forEach((wrapper: InstanceWrapper) => {
        const router = this.extractRouterFromWrapper(wrapper);
        if (router != null) {
          routers.push(router);
        }
      });
    });

    return routers;
  }

  private extractRouterFromWrapper(
    wrapper: InstanceWrapper,
  ): RouterInstance | null {
    const { instance, name } = wrapper;

    if (instance == null) {
      return null;
    }

    const router = Reflect.getMetadata(
      ROUTER_METADATA_KEY,
      instance.constructor,
    );

    if (router == null) {
      return null;
    }

    const middlewares: Array<
      Class<TRPCMiddleware> | Constructor<TRPCMiddleware>
    > = Reflect.getMetadata(MIDDLEWARES_KEY, instance.constructor) || [];

    return {
      name,
      instance,
      alias: router.alias,
      middlewares: middlewares,
      children: router.children ?? [],
    };
  }

  serializeRoutes(
    router: TRPCRouter,
    procedure: TRPCPublicProcedure,
  ): Record<string, any> {
    const routersByClass = new Map(
      this.getRouters().map((route) => [
        (route.instance as object).constructor as Type<unknown>,
        route,
      ]),
    );
    const childClasses = this.collectChildClasses(routersByClass);
    const routerSchema: RouterNode = {};
    const context: MountContext = {
      routersByClass,
      procedure,
      routerNodes: new WeakSet(),
      mountedRouters: new Set(),
    };

    routersByClass.forEach((route, routerClass) => {
      if (!childClasses.has(routerClass)) {
        this.mountRouter(routerSchema, ROOT_PARENT, route, context);
      }
    });

    const unmountedRouters = [...routersByClass.values()].filter(
      (route) => !context.mountedRouters.has(route),
    );
    if (unmountedRouters.length > 0) {
      const names = unmountedRouters.map((route) => route.name).join(', ');
      throw new Error(
        `Routers ${names} are nested inside themselves through "children".`,
      );
    }

    return routerSchema;
  }

  private collectChildClasses(
    routersByClass: Map<Type<unknown>, RouterInstance>,
  ): Map<Type<unknown>, string> {
    const parentNameByChild = new Map<Type<unknown>, string>();

    routersByClass.forEach((parent) => {
      parent.children.forEach((child) => {
        if (child == null) {
          throw new Error(
            `Router ${parent.name} has an undefined entry in "children", which usually means a circular import.`,
          );
        }
        if (!routersByClass.has(child)) {
          throw new Error(
            `Router ${parent.name} lists ${child.name} in "children", but ${child.name} is not a @Router() registered as a provider.`,
          );
        }
        const otherParentName = parentNameByChild.get(child);
        if (otherParentName != null) {
          throw new Error(
            `Router ${child.name} is listed in "children" of both ${otherParentName} and ${parent.name}. A router can have only one parent.`,
          );
        }
        parentNameByChild.set(child, parent.name);
      });
    });

    return parentNameByChild;
  }

  private mountRouter(
    target: RouterNode,
    parent: MountedParent,
    route: RouterInstance,
    context: MountContext,
  ): void {
    const { instance, name, alias, children } = route;
    const path = [...parent.path, camelCase(alias ?? name)];
    const middlewares = [...parent.middlewares, ...route.middlewares];
    const routerPath = path.join('.');
    const node = this.getOrCreateRouterNode(target, path, context.routerNodes);
    context.mountedRouters.add(route);

    const procedures = this.procedureFactory.getProcedures(
      instance,
      Object.getPrototypeOf(instance),
    );

    this.logger.log(`Router ${name} as ${routerPath}.`, 'Router Factory');

    const routerProcedures = this.procedureFactory.serializeProcedures(
      procedures,
      instance,
      routerPath,
      context.procedure,
      middlewares,
    );

    Object.entries(routerProcedures).forEach(([procedureName, procedure]) => {
      if (hasOwnKey(node, procedureName)) {
        const procedurePath = `${routerPath}.${procedureName}`;
        throw new Error(
          context.routerNodes.has(node[procedureName])
            ? `"${procedurePath}" is both a procedure and a router.`
            : `Procedure "${procedurePath}" is defined more than once.`,
        );
      }
      node[procedureName] = procedure;
    });

    children.forEach((child) => {
      this.mountRouter(
        node,
        { path, middlewares },
        context.routersByClass.get(child) as RouterInstance,
        context,
      );
    });
  }

  private getOrCreateRouterNode(
    target: RouterNode,
    path: Array<string>,
    routerNodes: WeakSet<object>,
  ): RouterNode {
    const key = path[path.length - 1];

    if (!hasOwnKey(target, key)) {
      const node: RouterNode = {};
      routerNodes.add(node);
      target[key] = node;
      return node;
    }

    if (!routerNodes.has(target[key])) {
      throw new Error(`"${path.join('.')}" is both a procedure and a router.`);
    }

    return target[key];
  }
}

type RouterNode = Record<string, any>;

interface MountedParent {
  path: Array<string>;
  middlewares: RouterInstance['middlewares'];
}

const ROOT_PARENT: MountedParent = { path: [], middlewares: [] };

interface MountContext {
  routersByClass: Map<Type<unknown>, RouterInstance>;
  procedure: TRPCPublicProcedure;
  routerNodes: WeakSet<object>;
  mountedRouters: Set<RouterInstance>;
}

function hasOwnKey(node: RouterNode, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(node, key);
}
