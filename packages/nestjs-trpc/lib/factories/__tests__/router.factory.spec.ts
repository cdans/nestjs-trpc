import { Test, TestingModule } from '@nestjs/testing';
import { RouterFactory } from '../router.factory';
import { ModulesContainer } from '@nestjs/core';
import { ProcedureFactory } from '../procedure.factory';
import { ROUTER_METADATA_KEY, MIDDLEWARES_KEY, PROCEDURE_TYPE_KEY, PROCEDURE_METADATA_KEY, TRPC_LOGGER } from '../../trpc.constants';
import { z } from 'zod';
import { initTRPC, TRPCError } from '@trpc/server';
import { TRPCMiddleware } from '../../interfaces';

const { router, procedure } = initTRPC.context().create();

describe('RouterFactory', () => {
  let routerFactory: RouterFactory;
  let modulesContainer: ModulesContainer;
  let procedureFactory: ProcedureFactory;

  beforeEach(async () => {

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RouterFactory,
        {
          provide: TRPC_LOGGER,
          useValue: {
            log: jest.fn(),
          },
        },
        {
          provide: ModulesContainer,
          useValue: new Map(),
        },
        {
          provide: ProcedureFactory,
          useValue: {
            getProcedures: jest.fn(),
            serializeProcedures: jest.fn(),
          },
        },
      ],
    }).compile();

    routerFactory = module.get<RouterFactory>(RouterFactory);
    modulesContainer = module.get<ModulesContainer>(ModulesContainer);
    procedureFactory = module.get<ProcedureFactory>(ProcedureFactory);
  });

  describe('getRouters', () => {
    it('should return an empty array if no routers are present', ()=> {
      const result = routerFactory.getRouters();
      expect(result).toHaveLength(0);
    });
    it('should return routers with correct metadata', () => {
      const userSchema = z.object({
        id: z.string(),
        name: z.string(),
      });

      class UserService {
        async getUser(userId: string) {
          return { id: userId, name: 'Test User' };
        }
      }

      class ProtectedMiddleware implements TRPCMiddleware {
        use(opts: any) {
          return opts;
        }
      }

      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'users' })
      class UserRouter {
        constructor(private readonly userService: UserService) {}

        @Reflect.metadata(PROCEDURE_TYPE_KEY, 'query')
        @Reflect.metadata(PROCEDURE_METADATA_KEY, {
          input: z.object({ userId: z.string() }),
          output: userSchema,
        })
        @Reflect.metadata(MIDDLEWARES_KEY, ProtectedMiddleware)
        async getUserById(userId: string, ctx: any, _opts: any): Promise<any> {
          const user = await this.userService.getUser(userId);
          if (ctx.ben) {
            throw new TRPCError({
              message: 'Could not find user.',
              code: 'NOT_FOUND',
            });
          }
          return user;
        }
      }

      class MockTestService {}

      // Create an instance of the router
      const userRouterInstance = new UserRouter(new UserService());
      const mockServiceInstance = new MockTestService();

      const mockModule = {
        providers: new Map([
          ['UserRouter', { 
            name: 'UserRouter',
            instance: userRouterInstance,
            isResolved: true
          }],
          ['MockService', { 
            name: 'MockService',
            instance: mockServiceInstance,
            isResolved: true
          }]
        ])
      };
      modulesContainer.set('TestModule', mockModule as any);

      const result = routerFactory.getRouters();

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        name: 'UserRouter',
        instance: userRouterInstance,
        alias: 'users',
        middlewares: [],
        children: [],
      });
    });
  });

  describe('serializeRoutes', () => {
    it('should serialize routes with procedures', () => {
      // Setup mock data
      const userSchema = z.object({
        id: z.string(),
        name: z.string(),
      });

      class UserService {
        async getUser(userId: string) {
          return { id: userId, name: 'Test User' };
        }
      }

      class ProtectedMiddleware implements TRPCMiddleware {
        use(opts: any) {
          return opts;
        }
      }

      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'users' })
      class UserRouter {
        constructor(private readonly userService: UserService) {}

        async getUserById(userId: string, ctx: any, _opts: any): Promise<any> {
          const user = await this.userService.getUser(userId);
          if (ctx.ben) {
            throw new TRPCError({
              message: 'Could not find user.',
              code: 'NOT_FOUND',
            });
          }
          return user;
        }
      }

      const userRouterInstance = new UserRouter(new UserService());

      // Setup ModulesContainer
      const mockModule = {
        providers: new Map([
          ['UserRouter', { 
            name: 'UserRouter',
            instance: userRouterInstance,
            isResolved: true
          }]
        ])
      };
      modulesContainer.set('TestModule', mockModule as any);

      // Mock getProcedures
      const mockProcedures = [{
        input: z.object({ userId: z.string() }),
        output: userSchema,
        type: 'query',
        name: 'getUserById',
        implementation: UserRouter.prototype.getUserById,
        params: [
          { type: 'input', index: 0, key: 'userId' },
          { type: 'context', index: 1 },
          { type: 'options', index: 2 },
        ],
        middlewares: ProtectedMiddleware,
      }];
      (procedureFactory.getProcedures as jest.Mock).mockReturnValue(mockProcedures);

      // Mock serializeProcedures
      (procedureFactory.serializeProcedures as jest.Mock).mockReturnValue({
        getUserById: procedure.query(() => { return "mock" }),
      });

      // Mock procedure builder
      const mockProcedureBuilder = {
        input: jest.fn().mockReturnThis(),
        output: jest.fn().mockReturnThis(),
        query: jest.fn().mockReturnThis(),
        use: jest.fn().mockReturnThis(),
      } as any;

      // Call serializeRoutes
      const result = routerFactory.serializeRoutes(router, mockProcedureBuilder);

      // Assertions
      expect(result).toHaveProperty('users');
      expect(result.users).toHaveProperty('getUserById');
      expect(procedureFactory.serializeProcedures).toHaveBeenCalledWith(
        mockProcedures,
        userRouterInstance,
        'users',
        mockProcedureBuilder,
        []
      );
    });
  });

  describe('serializeRoutes with children', () => {
    const procedureBuilder = {} as any;

    function registerRouters(
      routers: Array<{ instance: object; procedures: Record<string, any> }>,
    ) {
      const providers = new Map(
        routers.map(({ instance }) => [
          instance.constructor.name,
          { name: instance.constructor.name, instance, isResolved: true },
        ]),
      );
      modulesContainer.set('TestModule', { providers } as any);

      (procedureFactory.getProcedures as jest.Mock).mockReturnValue([]);
      (procedureFactory.serializeProcedures as jest.Mock).mockImplementation(
        (_procedures, instance) =>
          routers.find((router) => router.instance === instance)!.procedures,
      );
    }

    const query = (value: string) => procedure.query(() => value);

    it('serves a child only under its parent', async () => {
      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'users' })
      class UsersRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, {
        alias: 'admin',
        children: [UsersRouter],
      })
      class AdminRouter {}

      registerRouters([
        { instance: new AdminRouter(), procedures: {} },
        { instance: new UsersRouter(), procedures: { list: query('users') } },
      ]);

      const schema = routerFactory.serializeRoutes(router, procedureBuilder);
      const caller = router(schema).createCaller({}) as any;

      expect(Object.keys(schema)).toEqual(['admin']);
      await expect(caller.admin.users.list()).resolves.toBe('users');
    });

    const middlewaresPassedFor = (instance: object) =>
      (procedureFactory.serializeProcedures as jest.Mock).mock.calls.find(
        ([, calledInstance]) => calledInstance === instance,
      )![4];

    it('runs ancestor middlewares before a child\'s own, through every level', () => {
      class AuthMiddleware {}
      class AuditMiddleware {}
      class RolesMiddleware {}

      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'roles' })
      @Reflect.metadata(MIDDLEWARES_KEY, [RolesMiddleware])
      class RolesRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'users', children: [RolesRouter] })
      @Reflect.metadata(MIDDLEWARES_KEY, [AuditMiddleware])
      class UsersRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'admin', children: [UsersRouter] })
      @Reflect.metadata(MIDDLEWARES_KEY, [AuthMiddleware])
      class AdminRouter {}

      const rolesRouter = new RolesRouter();
      registerRouters([
        { instance: new AdminRouter(), procedures: {} },
        { instance: new UsersRouter(), procedures: {} },
        { instance: rolesRouter, procedures: { list: query('roles') } },
      ]);

      routerFactory.serializeRoutes(router, procedureBuilder);

      expect(middlewaresPassedFor(rolesRouter)).toEqual([
        AuthMiddleware,
        AuditMiddleware,
        RolesMiddleware,
      ]);
    });

    it('applies a parent\'s middlewares to its children when the parent has no procedures', () => {
      class AuthMiddleware {}

      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'users' })
      class UsersRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'admin', children: [UsersRouter] })
      @Reflect.metadata(MIDDLEWARES_KEY, [AuthMiddleware])
      class AdminRouter {}

      const usersRouter = new UsersRouter();
      registerRouters([
        { instance: new AdminRouter(), procedures: {} },
        { instance: usersRouter, procedures: { list: query('users') } },
      ]);

      routerFactory.serializeRoutes(router, procedureBuilder);

      expect(middlewaresPassedFor(usersRouter)).toEqual([AuthMiddleware]);
    });

    it('resolves children by class, so the same alias works at two levels', () => {
      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'controlling' })
      class AdminControllingRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'controlling' })
      class ControllingRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, {
        alias: 'admin',
        children: [AdminControllingRouter],
      })
      class AdminRouter {}

      registerRouters([
        { instance: new ControllingRouter(), procedures: { report: query('root') } },
        { instance: new AdminRouter(), procedures: {} },
        {
          instance: new AdminControllingRouter(),
          procedures: { audit: query('admin') },
        },
      ]);

      const schema = routerFactory.serializeRoutes(router, procedureBuilder);

      expect(Object.keys(schema.controlling)).toEqual(['report']);
      expect(Object.keys(schema.admin.controlling)).toEqual(['audit']);
    });

    it('merges siblings that share an alias', () => {
      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'users' })
      class UserQueriesRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'users' })
      class UserMutationsRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, {
        alias: 'admin',
        children: [UserQueriesRouter, UserMutationsRouter],
      })
      class AdminRouter {}

      registerRouters([
        { instance: new AdminRouter(), procedures: {} },
        { instance: new UserQueriesRouter(), procedures: { list: query('a') } },
        { instance: new UserMutationsRouter(), procedures: { create: query('b') } },
      ]);

      const schema = routerFactory.serializeRoutes(router, procedureBuilder);

      expect(Object.keys(schema.admin.users)).toEqual(['list', 'create']);
    });

    it('throws when two merged routers define the same procedure', () => {
      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'users' })
      class FirstUsersRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'users' })
      class SecondUsersRouter {}

      registerRouters([
        { instance: new FirstUsersRouter(), procedures: { list: query('a') } },
        { instance: new SecondUsersRouter(), procedures: { list: query('b') } },
      ]);

      expect(() => routerFactory.serializeRoutes(router, procedureBuilder)).toThrow(
        'Procedure "users.list" is defined more than once.',
      );
    });

    it('throws when a key is both a procedure and a router', () => {
      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'users' })
      class UsersRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, {
        alias: 'admin',
        children: [UsersRouter],
      })
      class AdminRouter {}

      registerRouters([
        { instance: new AdminRouter(), procedures: { users: query('a') } },
        { instance: new UsersRouter(), procedures: {} },
      ]);

      expect(() => routerFactory.serializeRoutes(router, procedureBuilder)).toThrow(
        '"admin.users" is both a procedure and a router.',
      );
    });

    it('throws when a router has two parents', () => {
      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'users' })
      class UsersRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'admin', children: [UsersRouter] })
      class AdminRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, { alias: 'portal', children: [UsersRouter] })
      class PortalRouter {}

      registerRouters([
        { instance: new AdminRouter(), procedures: {} },
        { instance: new PortalRouter(), procedures: {} },
        { instance: new UsersRouter(), procedures: {} },
      ]);

      expect(() => routerFactory.serializeRoutes(router, procedureBuilder)).toThrow(
        'Router UsersRouter is listed in "children" of both AdminRouter and PortalRouter. A router can have only one parent.',
      );
    });

    it('throws when a child is not a registered router', () => {
      class UnregisteredRouter {}

      @Reflect.metadata(ROUTER_METADATA_KEY, {
        alias: 'admin',
        children: [UnregisteredRouter],
      })
      class AdminRouter {}

      registerRouters([{ instance: new AdminRouter(), procedures: {} }]);

      expect(() => routerFactory.serializeRoutes(router, procedureBuilder)).toThrow(
        'Router AdminRouter lists UnregisteredRouter in "children", but UnregisteredRouter is not a @Router() registered as a provider.',
      );
    });

    it('throws when routers nest inside each other', () => {
      class FirstRouter {}
      class SecondRouter {}
      Reflect.defineMetadata(ROUTER_METADATA_KEY, { children: [SecondRouter] }, FirstRouter);
      Reflect.defineMetadata(ROUTER_METADATA_KEY, { children: [FirstRouter] }, SecondRouter);

      registerRouters([
        { instance: new FirstRouter(), procedures: {} },
        { instance: new SecondRouter(), procedures: {} },
      ]);

      expect(() => routerFactory.serializeRoutes(router, procedureBuilder)).toThrow(
        'Routers FirstRouter, SecondRouter are nested inside themselves through "children".',
      );
    });
  });
});
